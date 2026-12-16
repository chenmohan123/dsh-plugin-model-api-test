import * as React from 'react'
import { explain, stats } from '../shared/jobs.ts'
import type { Row } from './state.ts'
import type { Outcome, Translate } from '../shared/types.ts'
import { JsonView } from '../editor/index.tsx'
import { Copy, RequestView } from './ui.tsx'

const seconds = (v?: number) =>
  v == null ? '—' : v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(2)} s`
const titles = (t: Translate) => ({
  success: t('调用成功', 'Success'),
  failed: t('调用失败', 'Failed'),
  cancelled: t('已停止', 'Stopped'),
  timeout: t('请求超时', 'Timeout'),
  refused: t('已拒绝', 'Refused'),
  truncated: t('已截断', 'Truncated'),
  interrupted: t('异常中断', 'Interrupted'),
})

function Metrics({ o, t }: { o: Outcome; t: Translate }) {
  const u = o.usage
  return (
    <details className="mat-metrics">
      <summary>{t('详细统计', 'Details')}</summary>
      <dl className="mat-data">
        {[
          [t('首个内容', 'First content'), seconds(o.first)],
          [t('首个正文', 'First answer'), seconds(o.answer)],
          [t('总耗时', 'Elapsed'), seconds(o.duration)],
          [t('生成速度（估算）', 'Estimated speed'), o.speed ? `${o.speed.toFixed(1)} tok/s` : '—'],
          [t('输入', 'Input'), u.input],
          [t('输出', 'Output'), u.output],
          [t('其中思考', 'Reasoning'), u.reasoning],
          [t('缓存命中', 'Cache read'), u.cached],
          [t('缓存写入', 'Cache write'), u.cacheWrite],
          ['Total tokens', u.total],
          [t('实际模型', 'Returned model'), o.model],
          [t('结束原因', 'Finish'), o.finish],
          ['Request ID', o.requestId],
        ].map(([label, v]) => (
          <React.Fragment key={label}>
            <dt>{label}</dt>
            <dd>{v ?? '—'}</dd>
          </React.Fragment>
        ))}
      </dl>
      <small>
        {t(
          '生成速度按输出 Token 数除以首个内容到结束的秒数估算。',
          'Speed uses output tokens divided by seconds from first content to completion.',
        )}
      </small>
    </details>
  )
}

export function Result({
  r,
  t,
  en,
  stop,
  now,
}: {
  r: Row
  t: Translate
  en: boolean
  stop: () => void
  now: number
}) {
  const [tab, setTab] = React.useState('answer')
  const o = r.outcome
  const text = o?.text ?? r.text,
    reason = o?.reasoning ?? r.reasoning
  const pages = [
    ['answer', t('回答', 'Answer')],
    ['json', 'JSON'],
    ['request', t('请求', 'Request')],
    ['response', t('响应', 'Response')],
    ['events', t('事件', 'Events')],
  ]
  const verdict =
    o?.verdict === 'observed'
      ? t('已验证', 'Observed')
      : o?.verdict === 'unsupported'
        ? t('不支持', 'Unsupported')
        : o?.verdict
          ? t('无法判定', 'Inconclusive')
          : undefined
  const status = o
    ? titles(t)[o.status]
    : r.skipped
      ? t('未开始', 'Skipped')
      : r.start
        ? t('生成中', 'Running')
        : t('等待中', 'Queued')
  const outputRef = React.useRef<HTMLDivElement>(null),
    follow = React.useRef(true)
  React.useEffect(() => {
    const el = outputRef.current
    if (el && follow.current && !o) el.scrollTop = el.scrollHeight
  }, [text, tab, o])
  return (
    <section className="mat-card mat-result">
      <div className="mat-line">
        <div className="mat-clip">
          <strong title={r.label}>{r.label}</strong>
          <small title={r.address}>{r.address}</small>
        </div>
        {!o && !r.skipped && <button onClick={stop}>{t('停止', 'Stop')}</button>}
        {o && <Copy text={text} t={t} />}
      </div>
      <div className="mat-actions mat-status" role="status">
        <span className={`mat-badge ${o?.status === 'success' ? 'ok' : o ? 'err' : ''}`}>
          {o?.http ? `${o.http} · ` : ''}
          {status}
        </span>
        {verdict && <b>{verdict}</b>}
        {r.expectOK && o?.status === 'success' && (
          <span>
            {text.trim() === 'OK' ? t('符合预期', 'Matched OK') : t('与预期不同', 'Unexpected reply')}
          </span>
        )}
        <small>{o ? seconds(o.duration) : r.start ? seconds(now - r.start) : ''}</small>
      </div>
      {!o && !r.skipped && <progress />}
      <div className="mat-tabs">
        {pages.map(([key, label]) => (
          <button key={key} aria-pressed={key === tab} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {o?.error && (
        <div className="mat-error">
          <b>{explain(o.http, en)}</b>
          <pre>{o.error}</pre>
        </div>
      )}
      <div
        className="mat-output"
        ref={outputRef}
        onScroll={(e) => {
          const a = e.currentTarget
          follow.current = a.scrollHeight - a.clientHeight - a.scrollTop < 30
        }}
      >
        {tab === 'answer' && (
          <>
            {reason && (
              <details className="mat-reason">
                <summary>{t('思考内容 / 摘要', 'Reasoning / summary')}</summary>
                <pre>{reason}</pre>
              </details>
            )}
            <pre className="mat-answer">{text}</pre>
            {!!o?.tools?.length && (
              <>
                <h3>{t('工具调用（未执行）', 'Tool calls (not executed)')}</h3>
                <JsonView t={t} text={JSON.stringify(o.tools, null, 2)} />
              </>
            )}
          </>
        )}
        {tab === 'json' && <JsonView t={t} text={text} />}
        {tab === 'request' &&
          (o?.request ? (
            <RequestView request={o.request} t={t} />
          ) : (
            <small>
              {r.managed
                ? t('DSH 不提供原始请求，请转为直连。', 'Use direct API for HTTP details.')
                : t(
                    '请求结束后可查看，发送前可点「预览请求」。',
                    'View after completion or preview before sending.',
                  )}
            </small>
          ))}
        {tab === 'response' && o && (
          <>
            {o.headers && (
              <details>
                <summary>{t('响应头', 'Response headers')}</summary>
                <JsonView t={t} text={JSON.stringify(o.headers, null, 2)} />
              </details>
            )}
            <h3>{o.raw ? t('原始响应', 'Raw response') : t('组装结果', 'Assembled result')}</h3>
            <JsonView
              t={t}
              text={o.raw ?? JSON.stringify({ ...o, headers: undefined, request: undefined }, null, 2)}
            />
          </>
        )}
        {tab === 'events' && (
          <>
            <Copy text={r.events} t={t} />
            <pre>{r.events || t('暂无原始流事件', 'No raw stream events')}</pre>
          </>
        )}
      </div>
      {o && (
        <div className="mat-resultFoot">
          <div className="mat-actions">
            <span>
              {t('首字', 'First')} {seconds(o.first)}
            </span>
            <span>
              {t('正文', 'Answer')} {seconds(o.answer)}
            </span>
            <span>{o.usage.total ?? '—'} tokens</span>
          </div>
          <Metrics t={t} o={o} />
        </div>
      )}
    </section>
  )
}

export function Batch({ rows, t }: { rows: Row[]; t: Translate }) {
  return (
    <div className="mat-stack">
      {Array.from(new Set(rows.map((r) => r.target))).map((id) => {
        const group = rows.filter((r) => r.target === id),
          done = group.flatMap((r) => (r.outcome ? [r.outcome] : [])),
          s = stats(done)
        const rate = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}%` : '—')
        return (
          <div className="mat-card" key={id}>
            <div className="mat-line">
              <b>{group[0].label}</b>
              <small>
                {done.length} / {group.length}
              </small>
            </div>
            <progress value={done.length} max={group.length} />
            <dl className="mat-data">
              {[
                [
                  t('已开始 / 未开始', 'Started / pending'),
                  `${group.filter((x) => x.start).length} / ${group.filter((x) => !x.start).length}`,
                ],
                [t('成功率', 'Success rate'), `${rate(s.success, s.completed)} (${s.success}/${s.completed})`],
                [t('平均耗时', 'Mean'), seconds(s.mean)],
                ['P50 / P95', `${seconds(s.p50)} / ${seconds(s.p95)}`],
                [
                  t('失败与中断', 'Failures'),
                  done.filter((x) => ['failed', 'refused', 'interrupted'].includes(x.status)).length,
                ],
                [
                  t('截断 / 超时 / 取消', 'Truncated / timeout / stopped'),
                  `${done.filter((x) => x.status === 'truncated').length} / ${done.filter((x) => x.status === 'timeout').length} / ${s.cancelled}`,
                ],
                ['Tokens', s.tokens ?? '—'],
                ['OK', group[0].expectOK ? rate(s.matches, s.completed) : '—'],
              ].map(([k, v]) => (
                <React.Fragment key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </React.Fragment>
              ))}
            </dl>
            <small>
              {t(
                '耗时只统计成功请求，成功率排除主动取消。',
                'Latency uses successful requests. Cancelled runs are excluded from the success rate.',
              )}
            </small>
            <details>
              <summary>{t('逐次状态', 'Individual runs')}</summary>
              {done.map((o, i) => (
                <p key={i}>
                  {i + 1}. {titles(t)[o.status]} · {seconds(o.duration)} {o.error}
                </p>
              ))}
            </details>
          </div>
        )
      })}
    </div>
  )
}
