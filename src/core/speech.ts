/**
 * 语音输入：用浏览器内置的语音识别（Chrome / Edge 自带中英文模型），
 * 不需要额外下载模型；识别在浏览器里完成，文字直接插到光标处。
 */

export type SpeechLang = 'zh-CN' | 'en-US'

type SpeechRecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((event: SpeechResultEvent) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
}

interface SpeechResultEvent {
  resultIndex: number
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>
}

function recognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const scope = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike
    webkitSpeechRecognition?: new () => SpeechRecognitionLike
  }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

export function speechSupported(): boolean {
  return recognitionCtor() !== null
}

export interface SpeechHandle {
  stop: () => void
}

export interface SpeechOptions {
  lang: SpeechLang
  /** 一段识别完成后的文字 */
  onText: (text: string) => void
  /** 正在识别中的临时文字 */
  onInterim?: (text: string) => void
  onError: (message: string) => void
  onEnd: () => void
}

export function startSpeech(options: SpeechOptions): SpeechHandle | null {
  const Ctor = recognitionCtor()
  if (!Ctor) return null
  const recognition = new Ctor()
  recognition.lang = options.lang
  recognition.continuous = true
  recognition.interimResults = true
  recognition.onresult = (event) => {
    let interim = ''
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i]
      const text = result[0]?.transcript ?? ''
      if (result.isFinal) {
        if (text.trim()) options.onText(text)
      } else {
        interim += text
      }
    }
    if (interim.trim()) options.onInterim?.(interim)
  }
  recognition.onerror = (event) => {
    const code = event.error ?? 'unknown'
    const message =
      code === 'not-allowed' || code === 'service-not-allowed'
        ? '没有麦克风权限，请在浏览器地址栏里允许麦克风'
        : code === 'no-speech'
          ? '没有听到声音，请再说一次'
          : code === 'network'
            ? '语音服务需要联网（浏览器内置识别）'
            : `语音识别出错：${code}`
    options.onError(message)
  }
  recognition.onend = () => options.onEnd()
  try {
    recognition.start()
  } catch {
    options.onError('语音识别启动失败，请稍后再试')
    options.onEnd()
    return null
  }
  return {
    stop: () => {
      try {
        recognition.stop()
      } catch {
        // 已经停止
      }
    },
  }
}
