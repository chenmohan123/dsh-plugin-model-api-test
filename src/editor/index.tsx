import * as React from 'react'
import { defaultUser } from '../shared/defaults.ts'
import type { Photo, PromptProps, Translate } from '../shared/types.ts'
import { EditorDialog, TextEditor, usePromptSyntax, useValidation } from './TextEditor.tsx'
import { photoLimit, photoPatch, readPhoto } from './photos.ts'

export { Advanced } from './Advanced.tsx'
export { JsonView } from './TextEditor.tsx'

function limitMessage(limit: ReturnType<typeof photoLimit>, t: Translate) {
  switch (limit) {
    case 'count':
      return t('最多添加 8 张图片。', 'Attach up to 8 images.')
    case 'single':
      return t('每张图片最多 10 MiB。', 'Each image must be at most 10 MiB.')
    case 'messages':
      return t('Messages 每张图片最多 5 MiB。', 'Messages accepts up to 5 MiB per image.')
    case 'total':
      return t('图片合计不能超过 20 MiB。', 'Images must total at most 20 MiB.')
    default:
      return ''
  }
}

function PhotoList({
  images,
  update,
  t,
}: {
  images: Photo[]
  update: (images: Photo[]) => void
  t: Translate
}) {
  const [preview, show] = React.useState<Photo>()
  function swap(i: number, j: number) {
    const next = images.slice()
    next[i] = images[j]
    next[j] = images[i]
    update(next)
  }
  return (
    <div className="mat-editor-list">
      {images.map((image, i) => (
        <div key={i} className="mat-photo">
          <button
            type="button"
            className="mat-thumbnail"
            onClick={() => show(image)}
            aria-label={t('预览', 'Preview') + ` ${image.name}`}
          >
            <img src={image.data} alt="" draggable={false} />
          </button>
          <div className="mat-clip">
            <span title={image.name}>
              {i + 1}. {image.name}
            </span>
            <small>
              {image.width} × {image.height} ·{' '}
              {image.size < 1048576
                ? `${Math.ceil(image.size / 1024)} KiB`
                : `${(image.size / 1048576).toFixed(2)} MiB`}
            </small>
          </div>
          <div className="mat-editor-bar">
            <button
              type="button"
              disabled={!i}
              aria-label={t('上移', 'Move up') + ` ${i + 1}`}
              onClick={() => swap(i, i - 1)}
            >
              ↑
            </button>
            <button
              type="button"
              disabled={i === images.length - 1}
              aria-label={t('下移', 'Move down') + ` ${i + 1}`}
              onClick={() => swap(i, i + 1)}
            >
              ↓
            </button>
            <button type="button" onClick={() => update(images.filter((_, j) => j !== i))}>
              {t('移除', 'Remove')}
            </button>
          </div>
        </div>
      ))}
      {preview && (
        <EditorDialog title={preview.name} close={() => show(undefined)}>
          <div className="mat-editor-bar">
            <strong>{preview.name}</strong>
            <span className="mat-editor-gap" />
            <button type="button" onClick={() => show(undefined)}>
              {t('关闭', 'Close')}
            </button>
          </div>
          <img className="mat-photo-preview" src={preview.data} alt={preview.name} />
        </EditorDialog>
      )}
    </div>
  )
}

export function PromptEditor(props: PromptProps & { tools?: React.ReactNode }) {
  const { d, en, change, invalid, t, tools } = props
  const current = React.useRef(props)
  const input = React.useRef<HTMLInputElement>(null)
  const upload = React.useRef<AbortController | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [dragging, setDragging] = React.useState(false)
  const [notice, setNotice] = React.useState('')
  const [system, setSystem] = React.useState(!!d.system)
  React.useEffect(() => {
    if (d.system) setSystem(true)
  }, [d.system, d.systemMode])
  const length = React.useMemo(() => Array.from(d.user).length, [d.user])
  const managed = !!d.provider
  const unsupported = t(
    '通过 DSH 调用时不能发送图片，请移除图片或转为直连。',
    'DSH routes cannot send images. Remove them or switch to direct API.',
  )
  const problem = managed && d.images.length ? unsupported : limitMessage(photoLimit(d.images, d.protocol), t)
  const userError = usePromptSyntax(d.user, t, d.raw === undefined && d.userMode === 'json')
  const systemError = usePromptSyntax(d.system, t, d.raw === undefined && d.systemMode === 'json')
  const userLabel = t('用户提示词', 'User prompt'),
    systemLabel = t('系统提示词', 'System prompt')
  const reading = t('正在读取图片…', 'Reading images…')
  useValidation('user', d.raw === undefined && userError ? `${userLabel} · ${userError}` : '', invalid)
  useValidation('system', d.raw === undefined && systemError ? `${systemLabel} · ${systemError}` : '', invalid)
  useValidation('images', d.raw !== undefined ? '' : busy ? reading : problem, invalid)
  React.useLayoutEffect(() => {
    current.current = props
  })
  React.useLayoutEffect(() => () => upload.current?.abort(), [])

  function update(images: Photo[]) {
    setNotice('')
    const latest = current.current
    latest.change(photoPatch(latest.d, images, latest.en, latest.protectPrompt))
  }

  async function add(files: File[]) {
    if (!files.length || upload.current) return
    const issue = managed ? unsupported : limitMessage(photoLimit([...d.images, ...files], d.protocol), t)
    if (issue) return setNotice(issue)
    const controller = new AbortController()
    const pending: Photo[] = []
    upload.current = controller
    setBusy(true)
    setNotice('')
    try {
      for (const file of files) pending.push(await readPhoto(file, controller.signal))
      if (controller.signal.aborted) return
      // A user can keep typing, reorder or remove existing photos during decoding.
      const latest = current.current.d
      const images = [...latest.images, ...pending]
      const issue = latest.provider ? unsupported : limitMessage(photoLimit(images, latest.protocol), t)
      if (issue) setNotice(issue)
      else if (latest.raw === undefined) update(images)
    } catch {
      if (!controller.signal.aborted)
        setNotice(
          t(
            '未添加图片，请检查 PNG、JPEG 或 WebP 文件是否完整。',
            'No images added. Choose valid PNG, JPEG or WebP files.',
          ),
        )
    } finally {
      upload.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <div
      className={`mat-prompt${dragging ? ' mat-drop' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        e.stopPropagation()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false)
      }}
      onDrop={(e) => {
        setDragging(false)
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        e.stopPropagation()
        void add([...e.dataTransfer.files])
      }}
      onPaste={(e) => {
        if (!e.clipboardData.files.length) return
        e.preventDefault()
        e.stopPropagation()
        void add([...e.clipboardData.files])
      }}
    >
      <TextEditor
        t={t}
        label={userLabel}
        mode={d.userMode}
        setMode={(userMode) => change({ userMode })}
        text={d.user}
        change={(user) => change({ user })}
        error={userError}
        rows={4}
        placeholder={
          managed
            ? t('输入提示词', 'Enter a prompt')
            : t('输入提示词，或拖入、粘贴图片', 'Enter a prompt or drop or paste images')
        }
        actions={
          <>
            {!d.user.trim() && (
              <button
                type="button"
                onClick={() => change({ user: defaultUser(d.userMode, en, d.images.length) })}
              >
                {t('恢复默认提示词', 'Restore default')}
              </button>
            )}
            {tools}
          </>
        }
      />
      <div className="mat-editor-bar mat-prompt-tools">
        <input
          type="file"
          multiple
          hidden
          ref={input}
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            void add(Array.from(e.currentTarget.files ?? []))
            e.currentTarget.value = ''
          }}
        />
        {!managed && (
          <button
            type="button"
            title={t('添加图片，也可拖放或粘贴', 'Add, drop or paste images')}
            disabled={busy || d.images.length >= 8}
            onClick={() => input.current?.click()}
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 20 20"
              stroke="currentColor"
              strokeWidth="1.5"
              fill="none"
              aria-hidden="true"
            >
              <rect x="2" y="2.5" width="16" height="15" rx="2" />
              <circle cx="7" cy="7.5" r="1.5" />
              <path d="M3 16l5-5 2 2 4-5 4 4" />
            </svg>
            {t('图片', 'Image')}
            {!!d.images.length && ` · ${d.images.length}/8`}
          </button>
        )}
        <button
          type="button"
          aria-expanded={system}
          aria-invalid={!system && !!systemError}
          onClick={() => setSystem(!system)}
        >
          {system ? '▾ ' : '▸ '}
          {systemLabel}
          {!system && d.system && (systemError ? ' !' : ' •')}
        </button>
        <span className="mat-editor-gap" />
        <small>
          {length} {t('字', 'chars')}
        </small>
      </div>
      {busy && <progress aria-label={reading} />}
      {(problem || notice) && (
        <small className="mat-editor-error" role="status">
          {problem || notice}
        </small>
      )}
      {!!d.images.length && <PhotoList images={d.images} update={update} t={t} />}
      {system && (
        <TextEditor
          t={t}
          label={systemLabel}
          mode={d.systemMode}
          setMode={(systemMode) => change({ systemMode })}
          text={d.system}
          change={(system) => change({ system })}
          rows={3}
          error={systemError}
          placeholder={t('可选', 'Optional')}
        />
      )}
    </div>
  )
}
