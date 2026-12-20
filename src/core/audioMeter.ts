/**
 * 麦克风电平：拿一串频段能量给语音按钮画波形。
 * 只负责「看起来在说话」，识别仍然交给浏览器内置语音识别。
 */

export interface MicMeter {
  stop: () => void
}

export async function startMicMeter(
  deviceId: string,
  onLevels: (bands: number[]) => void,
  bandCount = 7,
): Promise<MicMeter | null> {
  if (!navigator.mediaDevices?.getUserMedia) return null
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: deviceId ? { deviceId: { exact: deviceId } } : true,
  })
  const ctx = new AudioContext()
  // 点击后才创建，但部分浏览器仍会以 suspended 启动，必须显式恢复，否则频谱恒为 0
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume()
    } catch {
      // 忽略：拿不到电平就画静态条
    }
  }
  const source = ctx.createMediaStreamSource(stream)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 512
  analyser.smoothingTimeConstant = 0.72
  source.connect(analyser)
  const data = new Uint8Array(analyser.frequencyBinCount)
  const time = new Uint8Array(analyser.fftSize)
  // 人声能量集中在低频，只取前 60 个 bin，柱子才会随说话整体起伏
  const usable = 60
  const shape = [0.55, 0.8, 1, 0.86, 0.72, 0.92, 0.62]
  let raf = 0
  let stopped = false

  const tick = () => {
    if (stopped) return
    analyser.getByteFrequencyData(data)
    analyser.getByteTimeDomainData(time)
    let sum = 0
    for (let i = 0; i < time.length; i++) {
      const value = (time[i] - 128) / 128
      sum += value * value
    }
    const rms = Math.sqrt(sum / time.length)
    // 开方拉伸：小声说话也能看到明显起伏
    const loudness = Math.min(1, Math.sqrt(rms) * 2.4)
    const now = performance.now()
    const step = Math.max(1, Math.floor(usable / bandCount))
    const bands: number[] = []
    for (let i = 0; i < bandCount; i++) {
      let energy = 0
      for (let j = 0; j < step; j++) energy += data[i * step + j] ?? 0
      const spectral = Math.min(1, energy / step / 140)
      const shaped = loudness * (shape[i % shape.length] ?? 0.8)
      // 静音时也轻轻呼吸，一眼能看出「正在听」
      const idle = 0.07 + 0.045 * Math.sin(now / 240 + i * 0.9)
      bands.push(Math.min(1, Math.max(spectral, shaped, idle)))
    }
    onLevels(bands)
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)

  return {
    stop: () => {
      stopped = true
      cancelAnimationFrame(raf)
      for (const track of stream.getTracks()) track.stop()
      void ctx.close()
    },
  }
}

/** 请求一次麦克风权限，顺便让设备名可见 */
export async function ensureMicPermission(): Promise<boolean> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    for (const track of stream.getTracks()) track.stop()
    return true
  } catch {
    return false
  }
}

export interface MicDevice {
  id: string
  label: string
}

export async function listMicDevices(): Promise<MicDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices
    .filter((device) => device.kind === 'audioinput')
    .map((device, index) => ({
      id: device.deviceId,
      label: device.label || `麦克风 ${index + 1}（未授权时看不到名称）`,
    }))
}
