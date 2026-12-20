import { useState } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Columns2,
  Merge,
  Plus,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { cx } from '../../core/cx'
import { isEndpointAlive } from '../../core/edges'
import {
  bandInfos,
  canRemoveCut,
  canSplitExtra,
  cutWidths,
  extrasStartingInBand,
  layoutLevels,
  mergeCandidates,
  type ScopeSelection,
} from '../../core/levels'
import { focusEditingBody } from '../../core/richText'
import { FILL_SWATCHES, STROKE_SWATCHES, type Swatch } from '../../core/palette'
import type { Board, EdgeKind, KgEdge, KgNode, NodeShape, NodeStyle, TextAlign } from '../../types/board'
import { useEditorStore } from '../../store/editorStore'
import { ColorPickerButton } from './ColorPicker'

const SHAPES: { value: NodeShape; label: string }[] = [
  { value: 'rect', label: '矩形' },
  { value: 'ellipse', label: '椭圆' },
  { value: 'parallelogram', label: '平行四边形' },
]
const EDGE_KINDS: { value: EdgeKind; label: string }[] = [
  { value: 'line', label: '直线' },
  { value: 'arrow', label: '单向箭头' },
  { value: 'double', label: '双向箭头' },
]
const ALIGNS: { value: TextAlign; label: string; icon: typeof AlignLeft }[] = [
  { value: 'left', label: '左对齐', icon: AlignLeft },
  { value: 'center', label: '居中', icon: AlignCenter },
  { value: 'right', label: '右对齐', icon: AlignRight },
]
const SHORTCUTS: [string, string][] = [
  ['左键拖动空白', '框选'],
  ['右键空白', '新建框 / 粘贴 / 插入图片'],
  ['空格 + 左键拖动', '平移画布'],
  ['滚轮', '缩放'],
  ['Shift + 滚轮', '平移画布'],
  ['双击框', '编辑'],
  ['Ctrl + Z', '撤销'],
  ['Ctrl + Y', '重做'],
  ['Delete', '删除所选 / 选中切口'],
  ['Ctrl + C / V', '复制 / 粘贴'],
  ['Enter', '编辑所选框'],
]

function Section({
  title,
  actions,
  children,
}: {
  title: string
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="kg-inspector__section">
      <div className="kg-section-head">
        <h3>{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  )
}

function SwatchRow(props: { swatches: Swatch[]; value: string; onChange: (value: string) => void }) {
  return (
    <div className="kg-swatches">
      {props.swatches.map((s) => (
        <button
          key={s.id}
          type="button"
          className={cx('kg-swatch', props.value === s.value && 'is-active')}
          style={{ background: s.value }}
          title={s.label}
          aria-label={s.label}
          onClick={() => props.onChange(s.value)}
        />
      ))}
      <ColorPickerButton value={props.value} onChange={props.onChange} />
    </div>
  )
}

function Segmented<T extends string>(props: {
  value: T
  options: { value: T; label: string; icon?: typeof AlignLeft }[]
  onChange: (value: T) => void
}) {
  const index = Math.max(
    0,
    props.options.findIndex((o) => o.value === props.value),
  )
  return (
    <div
      className="kg-segmented"
      style={
        {
          '--kg-seg-index': index,
          '--kg-seg-count': props.options.length,
        } as React.CSSProperties
      }
    >
      <span className="kg-segmented__thumb" aria-hidden="true" />
      {props.options.map((o) => {
        const Icon = o.icon
        return (
          <button
            key={o.value}
            type="button"
            className={cx(props.value === o.value && 'is-active')}
            aria-label={o.label}
            title={o.label}
            onClick={() => props.onChange(o.value)}
          >
            {Icon ? <Icon size={15} /> : o.label}
          </button>
        )
      })}
    </div>
  )
}

function Toggle(props: { checked: boolean; onChange: (checked: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="kg-toggle">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      <span>{props.children}</span>
    </label>
  )
}

function Slider(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  format?: (value: number) => string
  onChange: (value: number) => void
}) {
  return (
    <label className="kg-field">
      <span>{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      <output>{props.format ? props.format(props.value) : props.value}</output>
    </label>
  )
}

/** 点属性面板按钮后把焦点还给正文，用户可以接着打字 */
function restoreEditingFocus(nodeId: string): void {
  if (!(document.activeElement instanceof HTMLButtonElement)) return
  if (useEditorStore.getState().editingNodeId !== nodeId) return
  requestAnimationFrame(() => focusEditingBody(nodeId))
}

function NodeInspector({ node }: { node: KgNode }) {
  const layout = useEditorStore((s) => s.board?.layout)
  const levels = layout ? layoutLevels(layout) : []

  const update = (patch: Partial<KgNode>, coalesceKey?: string) => {
    useEditorStore.getState().updateNode(node.id, patch, { coalesceKey })
    restoreEditingFocus(node.id)
  }
  const updateStyle = (patch: Partial<NodeStyle>, coalesceKey?: string) =>
    update({ style: { ...node.style, ...patch } }, coalesceKey)

  const moveToLevel = (levelId: string) => {
    useEditorStore.getState().moveNodeToLevel(node.id, levelId || null)
  }

  return (
    <>
      <Section title="形状">
        <Segmented value={node.shape} options={SHAPES} onChange={(shape) => update({ shape })} />
      </Section>

      <Section title="填充">
        <SwatchRow
          swatches={FILL_SWATCHES}
          value={node.style.fill}
          onChange={(fill) => updateStyle({ fill })}
        />
      </Section>

      <Section title="边框">
        <SwatchRow
          swatches={STROKE_SWATCHES}
          value={node.style.stroke}
          onChange={(stroke) => updateStyle({ stroke })}
        />
        <Slider
          label="粗细"
          value={node.style.strokeWidth}
          min={0}
          max={6}
          step={0.5}
          onChange={(strokeWidth) => updateStyle({ strokeWidth }, `stroke:${node.id}`)}
        />
        <Toggle checked={node.style.dashed} onChange={(dashed) => updateStyle({ dashed })}>
          虚线边框
        </Toggle>
      </Section>

      <Section title="外观">
        <Slider
          label="透明度"
          value={node.style.opacity}
          min={0.2}
          max={1}
          step={0.05}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(opacity) => updateStyle({ opacity }, `opacity:${node.id}`)}
        />
        <Toggle checked={node.style.shadow} onChange={(shadow) => updateStyle({ shadow })}>
          阴影
        </Toggle>
        <Segmented value={node.style.align} options={ALIGNS} onChange={(align) => updateStyle({ align })} />
      </Section>

      <Section title="层级">
        <select
          className="kg-select"
          value={node.levelId ?? ''}
          onChange={(e) => moveToLevel(e.target.value)}
        >
          <option value="">未归层</option>
          {levels.map((level) => (
            <option key={level.id} value={level.id}>
              {level.type === 'band'
                ? `基础带 · ${level.name}`
                : `额外 · ${level.name}${level.from !== level.to ? `（跨${level.to - level.from + 1}带）` : ''}`}
            </option>
          ))}
        </select>
        <p className="kg-note">
          完整落进额外竖条就归它；否则按中心点归基础带。跨带竖条可以拖上下边跨到相邻基础带。
        </p>
      </Section>

      <Section title="尺寸">
        <Toggle checked={node.autoSize} onChange={(autoSize) => update({ autoSize })}>
          高度随内容自动撑开
        </Toggle>
        <p className="kg-note">
          {Math.round(node.w)} × {Math.round(node.h)}
        </p>
      </Section>

      <button
        type="button"
        className="kg-btn kg-btn--danger"
        onClick={() => useEditorStore.getState().deleteSelection()}
      >
        <Trash2 size={15} />
        删除框
      </button>
    </>
  )
}

function EdgeInspector({ edge, board }: { edge: KgEdge; board: Board }) {
  const update = (patch: Partial<KgEdge>, coalesceKey?: string) =>
    useEditorStore.getState().updateEdge(edge.id, patch, { coalesceKey })
  const brokenFrom = !isEndpointAlive(board, edge.from)
  const brokenTo = !isEndpointAlive(board, edge.to)
  const broken = brokenFrom || brokenTo

  const detach = () => {
    const patch: Partial<KgEdge> = {}
    if (brokenFrom) patch.from = { nodeId: edge.from.nodeId }
    if (brokenTo) patch.to = { nodeId: edge.to.nodeId }
    update(patch)
  }

  return (
    <>
      <Section title="连线类型">
        <Segmented value={edge.kind} options={EDGE_KINDS} onChange={(kind) => update({ kind })} />
        <Toggle checked={edge.dashed} onChange={(dashed) => update({ dashed })}>
          虚线
        </Toggle>
        <button
          type="button"
          className="kg-btn"
          onClick={() => update({ from: edge.to, to: edge.from })}
        >
          <ArrowLeftRight size={15} />
          反转方向
        </button>
      </Section>

      <Section title="中间节点">
        <button
          type="button"
          className="kg-btn"
          onClick={() => useEditorStore.getState().insertNodeOnEdge(edge.id)}
        >
          <Plus size={15} />
          在连线中间插入节点
        </button>
        <p className="kg-note">
          插入后这条连线拆成两段，新节点可以继续连向其他形状；把新连线拖到另一条线上松开，也会在交点自动插入节点。
        </p>
      </Section>

      <Section title="关系词">
        <input
          className="kg-input"
          value={edge.label}
          placeholder="例如：导致、包含、反例"
          onChange={(e) => update({ label: e.target.value }, `label:${edge.id}`)}
        />
        <p className="kg-note">也可以双击连线直接编辑。</p>
      </Section>

      {broken ? (
        <Section title="连线已失效">
          <p className="kg-warn">
            <TriangleAlert size={15} />
            原来连着的那段文字被修改或删除了。
          </p>
          <div className="kg-row">
            <button type="button" className="kg-btn" onClick={detach}>
              改为连到框
            </button>
            <button
              type="button"
              className="kg-btn kg-btn--danger"
              onClick={() => useEditorStore.getState().removeEdge(edge.id)}
            >
              删除连线
            </button>
          </div>
        </Section>
      ) : (
        <button
          type="button"
          className="kg-btn kg-btn--danger"
          onClick={() => useEditorStore.getState().removeEdge(edge.id)}
        >
          <Trash2 size={15} />
          删除连线
        </button>
      )}
    </>
  )
}

function CutInspector({ boundaryId, board }: { boundaryId: string; board: Board }) {
  const widths = cutWidths(board.layout, boundaryId)
  const canDelete = canRemoveCut(board.layout, boundaryId)
  return (
    <Section title="切口">
      <p className="kg-note">删除后两边块合并成一块；跨带块的边要先拆开再删。</p>
      <ul className="kg-keys">
        {widths.map((item) => (
          <li key={item.bandId}>
            <span>{item.bandName}</span>
            <span>
              左 {Math.round(item.left)} · 右 {Math.round(item.right)}
            </span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="kg-btn kg-btn--danger"
        disabled={!canDelete}
        onClick={() => useEditorStore.getState().removeCut(boundaryId)}
      >
        <Trash2 size={15} />
        删除切口
      </button>
      {!canDelete && <p className="kg-note">这块是跨带块的一部分，先在层级列表里拆开。</p>}
    </Section>
  )
}

function BoardInspector({
  board,
  scope,
}: {
  board: Board
  scope?: ScopeSelection | null
}) {
  const bands = bandInfos(board.layout)
  const onlyOneBand = bands.length <= 1
  const activeBandId = scope?.bandId ?? null
  const [openBands, setOpenBands] = useState<Set<string>>(new Set())

  const toggleBand = (id: string) => {
    setOpenBands((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <>
      <Section
        title="层级"
        actions={
          <div className="kg-section-actions">
            <button
              type="button"
              className="kg-iconbtn"
              aria-label="向上增加层级"
              title={
                activeBandId ? '在当前层级上方增加一条基础带' : '在最上面增加一条基础带'
              }
              onClick={() => {
                if (activeBandId) useEditorStore.getState().addBandRelative(activeBandId, 'above')
                else useEditorStore.getState().addBandAt('top')
              }}
            >
              <ArrowUp size={15} />
            </button>
            <button
              type="button"
              className="kg-iconbtn"
              aria-label="向下增加层级"
              title={
                activeBandId ? '在当前层级下方增加一条基础带' : '在最下面增加一条基础带'
              }
              onClick={() => {
                if (activeBandId) useEditorStore.getState().addBandRelative(activeBandId, 'below')
                else useEditorStore.getState().addBandAt('bottom')
              }}
            >
              <ArrowDown size={15} />
            </button>
          </div>
        }
      >
        <div className="kg-levels-list">
          {bands.map((band) => {
            const extras = extrasStartingInBand(board.layout, band.id)
            return (
              <div key={band.id} className="kg-levels-item-wrap">
                <div className="kg-levels-item kg-levels-item--band">
                  <input
                    className="kg-input"
                    value={band.name}
                    onChange={(e) =>
                      useEditorStore.getState().renameLevel(band.id, e.target.value)
                    }
                  />
                  <span className="kg-levels-item__h">
                    {Math.round(band.rect.width)}×{Math.round(band.rect.height)}
                  </span>
                  <button
                    type="button"
                    className="kg-iconbtn"
                    aria-label={`删除${band.name}`}
                    title={onlyOneBand ? '至少要保留一条基础带' : '删除这条基础带'}
                    disabled={onlyOneBand}
                    onClick={() => useEditorStore.getState().removeBand(band.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>

                {extras.length > 0 && (
                  <button
                    type="button"
                    className={cx(
                      'kg-levels-drawer-toggle',
                      openBands.has(band.id) && 'is-open',
                    )}
                    onClick={() => toggleBand(band.id)}
                    aria-expanded={openBands.has(band.id)}
                  >
                    {openBands.has(band.id) ? (
                      <ChevronDown size={13} />
                    ) : (
                      <ChevronRight size={13} />
                    )}
                    次层级 {extras.length}
                  </button>
                )}

                {openBands.has(band.id) && extras.map((extra) => {
                  const span = extra.to - extra.from + 1
                  const canCutExtra = canSplitExtra(board.layout, extra.id, board.nodes)
                  const candidates = mergeCandidates(board.layout, extra.id)
                  return (
                    <div key={extra.id} className="kg-levels-extra">
                      <div className="kg-levels-item">
                        <input
                          className="kg-input"
                          value={extra.name}
                          onChange={(e) =>
                            useEditorStore.getState().renameLevel(extra.id, e.target.value)
                          }
                        />
                      </div>
                      <div className="kg-levels-item kg-levels-item--meta">
                        <span className="kg-levels-item__h">
                          {Math.round(extra.rect.width)}×{Math.round(extra.rect.height)}
                        </span>
                        {span > 1 && (
                          <span className="kg-levels-item__span">跨{span}带</span>
                        )}
                        <span className="kg-levels-item__spacer" />
                        <button
                          type="button"
                          className="kg-iconbtn"
                          aria-label={`左右切分${extra.name}`}
                          title={canCutExtra ? '把这条额外竖条再左右切一刀' : '太窄，或形状挡住了切线'}
                          disabled={!canCutExtra}
                          onClick={() => useEditorStore.getState().splitExtra(extra.id)}
                        >
                          <Columns2 size={14} />
                        </button>
                        <button
                          type="button"
                          className="kg-iconbtn"
                          aria-label={`删除${extra.name}`}
                          title="删除这块，面积回到基础带（切口保留）"
                          onClick={() => useEditorStore.getState().removeExtra(extra.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                      {candidates.length > 0 && (
                        <div className="kg-levels-merge">
                          {candidates.map((candidate) => (
                            <button
                              key={candidate.id}
                              type="button"
                              title={`与「${candidate.name}」宽度一致，合并成跨带竖条`}
                              onClick={() =>
                                useEditorStore.getState().mergeExtras(extra.id, candidate.id)
                              }
                            >
                              <Merge size={12} />
                              {`${candidate.direction === 'up' ? '合并上方' : '合并下方'}「${candidate.name}」`}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
        <p className="kg-note">
          横向基础带是父级；带里切出来的次层级填满带高、共用竖边。
          双击空白选中层级 / 次层级后可整体拖动；拖带线或上下边线调高度，拖切口调宽度；
          次层级上下边拖过带线可以跨带，宽度对齐后可以合并。
        </p>
      </Section>

      <Section title="本图谱">
        <p className="kg-note">
          {board.nodes.length} 个框 · {board.edges.length} 条连线
        </p>
      </Section>

      <Section title="快捷键">
        <ul className="kg-keys">
          {SHORTCUTS.map(([key, action]) => (
            <li key={key}>
              <kbd>{key}</kbd>
              <span>{action}</span>
            </li>
          ))}
        </ul>
        <p className="kg-note">macOS 上 Ctrl 换成 ⌘。</p>
      </Section>
    </>
  )
}

export function Inspector() {
  const board = useEditorStore((s) => s.board)
  const nodeIds = useEditorStore((s) => s.selection.nodeIds)
  const edgeIds = useEditorStore((s) => s.selection.edgeIds)
  const selectedBoundaryId = useEditorStore((s) => s.selectedBoundaryId)
  const scopeSelection = useEditorStore((s) => s.scopeSelection)
  if (!board) return null

  const node = nodeIds.length === 1 ? board.nodes.find((n) => n.id === nodeIds[0]) : undefined
  const edge = edgeIds.length === 1 ? board.edges.find((e) => e.id === edgeIds[0]) : undefined

  return (
    <aside className="kg-inspector" aria-label="属性">
      {node ? (
        <NodeInspector node={node} />
      ) : edge ? (
        <EdgeInspector edge={edge} board={board} />
      ) : selectedBoundaryId && board.layout.boundaries.some((b) => b.id === selectedBoundaryId) ? (
        <CutInspector boundaryId={selectedBoundaryId} board={board} />
      ) : scopeSelection ? (
        <BoardInspector board={board} scope={scopeSelection} />
      ) : nodeIds.length > 1 ? (
        <Section title={`已选中 ${nodeIds.length} 个框`}>
          <button
            type="button"
            className="kg-btn kg-btn--danger"
            onClick={() => useEditorStore.getState().deleteSelection()}
          >
            <Trash2 size={15} />
            删除所选
          </button>
        </Section>
      ) : (
        <BoardInspector board={board} scope={scopeSelection} />
      )}
    </aside>
  )
}
