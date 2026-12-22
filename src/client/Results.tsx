import * as React from 'react'
import { labels, type Row } from './state.ts'
import type { Translate } from '../shared/types.ts'
import { explain } from '../shared/jobs.ts'
import { JsonView } from '../editor/index.tsx'
import { Copy, RequestView } from './ui.tsx'
import { answerText, reasoningView, reasoningTime, scrollReading, type Reading } from './reasoning.ts'
import {
  batchSummary,
  followAnswer,
  httpStatus,
  metrics,
  pendingRows,
  responseText,
  resultPanel,
  resultStatus,
  seconds,
} from './resultState.ts'
import css from './results.css'

type Props = {
  rows: Row[]
  batch: boolean
  busy: boolean
  now: number
  t: Translate
  en: boolean
  stop: (id?: string) => void
  onReading: (id: string, reading: Reading) => void
  clear: () => void
  previous: boolean
}

export function Results(props: Props) {
  const { rows, batch, busy, now, t, en, stop, clear, previous } = props
  const [selected, select] = React.useState('')
  const detailId = React.useId()
  const { groups, group, row: r, split: multi, name, http } = resultPanel(rows, batch, selected)
  const probe = r?.probe
  const done = rows.filter((x) => x.outcome).length
  const skipped = rows.filter((x) => x.skipped).length
  const title = previous
    ? t('上次结果', 'Previous results')
    : batch
      ? t('批量统计', 'Batch results')
      : probe
        ? t('探测结果', 'Probe results')
        : multi
          ? t('对比结果', 'Comparison')
          : t('测试结果', 'Test result')
  const m = r && metrics(r, now)
  const detailTitle = t('执行详情', 'Execution details')
  return (
    <>
      <style>{css}</style>
      <section className="mat-card mat-r" aria-label={r ? title : undefined}>
        {!r ? (
          <div className="mat-r-empty">{t('等待发送', 'Ready')}</div>
        ) : (
          <>
            <div className="mat-actions mat-r-head">
              <h3>{title}</h3>
              {multi ? (
                <small role="status">
                  {done} / {rows.length}
                  {!!skipped && ` · ${t('未开始', 'Skipped')} ${skipped}`}
                </small>
              ) : (
                <>
                  <span role="status">
                    <Status r={r} t={t} />
                  </span>
                  {r.outcome?.http && <small>HTTP {r.outcome.http}</small>}
                  <div className="mat-r-values">
                    <span>
                      {t('总耗时', 'Elapsed')} <b>{m.elapsed}</b>
                    </span>
                    <span>
                      {t('首个正文', 'First answer')} <b>{m.answer}</b>
                    </span>
                    <span>
                      {t('估算速度', 'Est. speed')} <b>{m.speed}</b>
                    </span>
                    <span>
                      Tokens <b>{m.tokens}</b>
                    </span>
                  </div>
                </>
              )}
              {busy ? (
                <button onClick={() => stop()}>{multi ? t('停止全部', 'Stop all') : t('停止', 'Stop')}</button>
              ) : (
                <button onClick={clear}>{t('仅清除结果', 'Clear results')}</button>
              )}
            </div>
            {busy && (
              <progress aria-label={title} max={rows.length} value={multi ? done + skipped : undefined} />
            )}
            {multi && (
              <div className="mat-r-table mat-r-overview">
                <table aria-label={title}>
                  <thead>
                    <tr>
                      <th>{probe ? t('能力', 'Probe') : t('模型', 'Model')}</th>
                      <th>{batch ? t('请求成功', 'Success') : t('状态', 'Status')}</th>
                      <th>{batch ? t('平均', 'Mean') : t('首个正文', 'First answer')}</th>
                      <th>{batch ? 'P95' : t('耗时', 'Time')}</th>
                      <th className="mat-r-extra">Tokens</th>
                      {busy && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((g) => {
                      const x = g[0],
                        v = metrics(x, now),
                        s = batch ? batchSummary(g) : null,
                        pending = pendingRows(g)
                      return (
                        <tr key={x.id} data-picked={g === group} onClick={() => select(x.id)}>
                          <td>
                            <button aria-pressed={g === group} aria-controls={detailId}>
                              {x.label}
                            </button>
                          </td>
                          <td>
                            {s ? (
                              <>
                                {s.completed ? `${s.success}/${s.completed}` : '—'}
                                {s.matchRate != null && s.success > s.matches && (
                                  <small className="mat-warn"> OK {s.matchRate}</small>
                                )}
                                {s.skipped + s.cancelled > 0 && (
                                  <small>
                                    {' '}
                                    {t('取消', 'Stopped')} {s.cancelled} · {t('未开始', 'Skipped')} {s.skipped}
                                  </small>
                                )}
                              </>
                            ) : (
                              <Status r={x} t={t} />
                            )}
                          </td>
                          <td>{s ? seconds(s.mean) : v.answer}</td>
                          <td>{s ? seconds(s.p95) : v.elapsed}</td>
                          <td className="mat-r-extra">{s ? (s.tokens ?? '—') : v.tokens}</td>
                          {busy && (
                            <td>
                              {!!pending.length && (
                                <button
                                  aria-label={`${t('停止', 'Stop')} ${x.label}`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    pending.forEach((item) => stop(item.id))
                                  }}
                                >
                                  {t('停止', 'Stop')}
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {!multi && (
              <>
                <div className="mat-actions mat-r-source">
                  <b>{r.label}</b>
                  <small>{r.address}</small>
                </div>
                <Answer key={r.id} r={r} t={t} en={en} now={now} onReading={props.onReading} />
              </>
            )}
          </>
        )}
      </section>
      {multi && r && (
        <section
          className="mat-card mat-r mat-r-detail"
          id={detailId}
          aria-label={`${detailTitle} · ${r.label}`}
        >
          <header className="mat-r-detailHead">
            <div className="mat-actions mat-r-head">
              <h3>{detailTitle}</h3>
              {probe && <small>{labels(t)[probe]}</small>}
              <div className="mat-actions mat-r-detailStatus">
                {batch ? (
                  <small>
                    {t(
                      `${group.length} 次请求`,
                      `${group.length} ${group.length === 1 ? 'request' : 'requests'}`,
                    )}
                  </small>
                ) : (
                  <>
                    {(!http || (http.tone === 'ok' && resultStatus(r, t).tone !== 'ok')) && (
                      <Status r={r} t={t} />
                    )}
                    {http && <HttpCode http={http} />}
                  </>
                )}
              </div>
            </div>
            <div className="mat-r-identity" aria-live="polite" aria-atomic="true">
              <b title={r.label}>{name}</b>
              {r.address && <code>{r.address}</code>}
            </div>
          </header>
          {batch ? (
            <BatchDetail key={r.id} {...props} rows={group} />
          ) : (
            <Answer key={r.id} r={r} t={t} en={en} now={now} onReading={props.onReading} />
          )}
        </section>
      )}
    </>
  )
}

function HttpCode({ http }: { http: ReturnType<typeof httpStatus> }) {
  return http ? <span className={`mat-r-http mat-r-${http.tone}`}>HTTP {http.code}</span> : null
}

function Status({ r, t }: { r: Row; t: Translate }) {
  const { tone, label } = resultStatus(r, t)
  return <span className={`mat-badge mat-r-${tone}`}>{label}</span>
}

function Data({ items, t }: { items: [string, string | number | undefined][]; t: Translate }) {
  return (
    <>
      <Copy
        t={t}
        name={t('复制统计', 'Copy stats')}
        text={items.map(([k, v]) => `${k}: ${v ?? '—'}`).join('\n')}
      />
      <dl className="mat-data">
        {items.map(([k, v]) => (
          <React.Fragment key={k}>
            <dt>{k}</dt>
            <dd>{v ?? '—'}</dd>
          </React.Fragment>
        ))}
      </dl>
    </>
  )
}

type Reasoning = NonNullable<ReturnType<typeof reasoningView>>

function ReasoningPanel({
  view,
  reading = {},
  change,
  t,
}: {
  view: Reasoning
  reading?: Reading
  change: (next: Reading) => void
  t: Translate
}) {
  const id = React.useId()
  const box = React.useRef<HTMLPreElement>(null)
  const { content, phase, expanded, follow } = view
  const thinking = phase === 'thinking'
  const title = {
    thinking: t('思考中…', 'Thinking…'),
    complete: t('已思考', 'Thought for'),
    interrupted: t('思考已中断', 'Reasoning interrupted'),
    summary: t('思考内容 / 摘要', 'Reasoning / summary'),
  }[phase]
  const elapsed = reasoningTime(view)
  // Keep this scroller independent of the answer, including when switching models or hiding a narrow pane.
  React.useLayoutEffect(() => {
    const el = box.current
    if (!el || !expanded) return
    const restore = () => {
      if (!el.clientHeight) return
      if (follow || reading.top === 'end') el.scrollTop = el.scrollHeight
      else if (reading.top !== undefined) el.scrollTop = reading.top
    }
    restore()
    const resize = new ResizeObserver(restore)
    resize.observe(el)
    return () => resize.disconnect()
  }, [expanded, follow, reading.top])
  React.useLayoutEffect(() => {
    const el = box.current
    if (el && follow) el.scrollTop = el.scrollHeight
  }, [content, follow])

  return (
    <section className="mat-r-reason">
      <div className="mat-line">
        <button
          type="button"
          className="mat-r-disclose"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => change({ ...reading, open: !expanded })}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m6 3.5 4.5 4.5L6 12.5" />
          </svg>
          <span>{title}</span>
          {elapsed && (
            <span
              className="mat-r-clock"
              title={t('从首段思考到首段正文的估算时间', 'Estimated from first reasoning to first answer')}
            >
              {elapsed}
            </span>
          )}
        </button>
        <Copy text={content} name={t('复制思考', 'Copy reasoning')} t={t} />
      </div>
      <pre
        id={id}
        hidden={!expanded}
        ref={box}
        tabIndex={0}
        aria-label={t('思考内容 / 摘要', 'Reasoning / summary')}
        onScroll={(event) => {
          const el = event.currentTarget
          if (!expanded || el.hidden) return
          const next = scrollReading(reading, el.scrollTop, el.scrollHeight, el.clientHeight, thinking)
          if (next !== reading) change(next)
        }}
      >
        {expanded ? content : null}
      </pre>
    </section>
  )
}

function Answer({ r, t, en, now, onReading }: Pick<Props, 't' | 'en' | 'now' | 'onReading'> & { r: Row }) {
  const [tab, setTab] = React.useState('answer'),
    [debug, setDebug] = React.useState('request')
  const o = r.outcome,
    text = answerText(r),
    reason = reasoningView(r, now, r.reading),
    u = o?.usage
  const ref = React.useRef<HTMLDivElement>(null),
    follow = React.useRef(true)
  React.useEffect(() => {
    const el = ref.current
    if (el && followAnswer(tab, follow.current, !!o)) el.scrollTop = el.scrollHeight
  }, [text, tab, o])
  const tabs = (pairs: string[][], active: string, set: (v: string) => void) => (
    <div className="mat-tabs">
      {pairs.map(([id, label]) => (
        <button key={id} aria-pressed={active === id} onClick={() => set(id)}>
          {label}
        </button>
      ))}
    </div>
  )
  const m = metrics(r, 0)
  return (
    <>
      <div className="mat-line mat-r-nav">
        {tabs(
          [
            ['answer', t('回答', 'Answer')],
            ['stats', t('统计', 'Stats')],
            ['debug', t('调试', 'Debug')],
          ],
          tab,
          setTab,
        )}
        {tab === 'answer' && text && <Copy text={text} name={t('复制回答', 'Copy answer')} t={t} />}
      </div>
      {tab === 'answer' && reason && (
        <ReasoningPanel view={reason} reading={r.reading} t={t} change={(next) => onReading(r.id, next)} />
      )}
      <div
        className="mat-r-body"
        key={tab}
        ref={ref}
        onScroll={(e) => {
          if (tab === 'answer') {
            const el = e.currentTarget
            follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 30
          }
        }}
      >
        {tab === 'answer' && (
          <>
            {o?.error && (
              <div className="mat-error">
                <div className="mat-line">
                  <b>{explain(o.http, en)}</b>
                  <Copy text={o.error} t={t} name={t('复制错误', 'Copy error')} />
                </div>
                <pre>{o.error}</pre>
              </div>
            )}
            {text && <pre className="mat-r-text">{text}</pre>}
            {!!o?.tools?.length && (
              <>
                <h3>{t('工具调用（未执行）', 'Tool calls (not executed)')}</h3>
                <JsonView text={JSON.stringify(o.tools, null, 2)} t={t} />
              </>
            )}
          </>
        )}
        {tab === 'stats' &&
          (o ? (
            <>
              <Data
                t={t}
                items={[
                  [t('首个内容', 'First content'), seconds(o.first)],
                  ...(reason?.elapsed === undefined
                    ? []
                    : [
                        [t('思考耗时（估算）', 'Reasoning time (est.)'), reasoningTime(reason)] as [
                          string,
                          string | undefined,
                        ],
                      ]),
                  [t('首个正文', 'First answer'), m.answer],
                  [t('总耗时', 'Elapsed'), m.elapsed],
                  [t('估算速度', 'Estimated speed'), m.speed],
                  [t('输入', 'Input'), u?.input],
                  [t('输出', 'Output'), u?.output],
                  [t('其中思考', 'Reasoning'), u?.reasoning],
                  [t('缓存命中', 'Cache read'), u?.cached],
                  [t('缓存写入', 'Cache write'), u?.cacheWrite],
                  [t('总用量', 'Total tokens'), u?.total],
                  [t('实际模型', 'Returned model'), o.model],
                  [t('结束原因', 'Finish'), o.finish],
                  ['Request ID', o.requestId],
                ]}
              />
              <small>
                {t(
                  '估算速度 = 输出 Token ÷ 首个内容到结束的秒数',
                  'Speed = output tokens / seconds from first content to completion',
                )}
              </small>
            </>
          ) : (
            <Status r={r} t={t} />
          ))}
        {tab === 'debug' && (
          <>
            {tabs(
              [
                ['request', t('请求', 'Request')],
                ['response', t('响应', 'Response')],
                ['events', t('事件', 'Events')],
                ['json', t('回答 JSON', 'Answer JSON')],
              ],
              debug,
              setDebug,
            )}
            <div key={debug}>
              {debug === 'json' && <JsonView text={o?.text ?? r.text} t={t} />}
              {debug === 'request' &&
                (o?.request ? (
                  <RequestView t={t} request={o.request} />
                ) : (
                  <small>
                    {r.managed
                      ? t('DSH 不提供原始请求', 'DSH does not expose HTTP requests')
                      : t('暂无请求报文', 'No request available')}
                  </small>
                ))}
              {debug === 'response' &&
                (o ? (
                  <>
                    {o.headers && (
                      <details>
                        <summary>{t('响应头', 'Response headers')}</summary>
                        <JsonView text={JSON.stringify(o.headers, null, 2)} t={t} />
                      </details>
                    )}
                    <h3>{o.raw != null ? t('原始响应', 'Raw response') : t('组装结果', 'Assembled result')}</h3>
                    <JsonView text={responseText(o)} t={t} />
                  </>
                ) : (
                  <small>{t('暂无响应', 'No response')}</small>
                ))}
              {debug === 'events' &&
                (r.events ? (
                  <>
                    <Copy text={r.events} t={t} />
                    <pre>{r.events}</pre>
                  </>
                ) : (
                  <small>{t('暂无原始流事件', 'No raw events')}</small>
                ))}
            </div>
          </>
        )}
      </div>
    </>
  )
}

function BatchDetail({ rows, t, now, stop, busy, en }: Props) {
  const [stats, setStats] = React.useState(false)
  const s = batchSummary(rows)
  return (
    <>
      <div className="mat-tabs mat-r-nav">
        <button aria-pressed={!stats} onClick={() => setStats(false)}>
          {t('逐次结果', 'Runs')}
        </button>
        <button aria-pressed={stats} onClick={() => setStats(true)}>
          {t('完整统计', 'Statistics')}
        </button>
      </div>
      {stats ? (
        <div className="mat-r-body">
          <Data
            t={t}
            items={[
              [t('已开始 / 未开始', 'Started / not started'), `${s.started} / ${rows.length - s.started}`],
              [
                t('请求成功率', 'Success rate'),
                s.completed ? `${s.successRate} (${s.success}/${s.completed})` : '—',
              ],
              [t('失败与中断', 'Failures'), s.failed],
              [
                t('截断 / 超时 / 取消', 'Truncated / timeout / stopped'),
                `${s.truncated} / ${s.timeout} / ${s.cancelled}`,
              ],
              [t('平均耗时', 'Mean'), seconds(s.mean)],
              ['P50 / P95', `${seconds(s.p50)} / ${seconds(s.p95)}`],
              ['Tokens', s.tokens],
              [t('OK 命中率', 'OK match rate'), s.matchRate],
            ]}
          />
          <small>
            {t(
              '耗时仅统计成功请求，成功率排除取消。',
              'Latency uses successful requests. Rates exclude cancellations.',
            )}
          </small>
        </div>
      ) : (
        <div className="mat-r-table">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{t('状态', 'Status')}</th>
                <th>{t('耗时', 'Time')}</th>
                <th>Tokens</th>
                {busy && <th />}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <React.Fragment key={r.id}>
                  <tr>
                    <td>{i + 1}</td>
                    <td>
                      <Status r={r} t={t} /> <HttpCode http={httpStatus(r)} />
                    </td>
                    <td>{metrics(r, now).elapsed}</td>
                    <td>{r.outcome?.usage.total ?? '—'}</td>
                    {busy && (
                      <td>
                        {!r.outcome && !r.skipped && (
                          <button onClick={() => stop(r.id)}>{t('停止', 'Stop')}</button>
                        )}
                      </td>
                    )}
                  </tr>
                  {r.outcome?.error && (
                    <tr>
                      <td colSpan={busy ? 5 : 4} className="mat-error">
                        {explain(r.outcome.http, en)} {r.outcome.error}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
