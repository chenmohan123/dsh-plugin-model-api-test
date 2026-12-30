export type Protocol = 'chat' | 'responses' | 'messages' | 'dashscope'
export type Translate = (zh: string, en: string) => string
export type Mode = 'text' | 'json'
export type Probe = 'connect' | 'vision' | 'structured' | 'tools' | 'thinking'
export type Dict = Record<string, any>
export interface Photo {
  name: string
  data: string
  size: number
  width?: number
  height?: number
} // data URL
export interface Params {
  stream: boolean
  temperature?: number
  temperatureExplicit?: boolean
  thinking?: 'on' | 'off'
  thinkingFormat?: 'auto' | 'effort' | 'deepseek' | 'qwen' | 'adaptive' | 'budget'
  effort?: string
  budget?: number
  seed?: number
  maxTokens?: number
  maxField?: string
  topP?: number
  topK?: number
  frequencyPenalty?: number
  presencePenalty?: number
  repetitionPenalty?: number
  stop?: string[]
  includeUsage?: boolean | 'omit' // Unset requests usage for streaming Chat; omit skips the field entirely.
  format?: 'text' | 'json_object' | 'json_schema'
  schema?: Dict
  extra?: Dict
  tools?: Dict[]
}
export interface Connection {
  protocol: Protocol
  url: string
  listUrl?: string
  exact?: boolean
  auth?: 'auto' | 'bearer' | 'x-api-key' | 'none'
  version?: string
  dashMode?: 'auto' | 'text' | 'multimodal'
  headers: Record<string, string>
  timeout: number // seconds
}
export interface Prompt {
  system: string
  user: string
  systemMode: Mode
  userMode: Mode
}
export interface Draft extends Connection, Prompt {
  model: string
  provider?: string // set only for DSH managed routes
  key: string // transient
  params: Params
  images: Photo[]
  raw?: string // editable request JSON, undefined for form
  connectionId?: string
  modelId?: string // saved model record
  revision?: number // library snapshot version
  connectionVersion?: string
  modelVersion?: string
  stored?: boolean // explicitly use saved credentials
  visionHint?: boolean // from the selected model's advertised input types
}
export interface WireRequest {
  url: string
  headers: Record<string, string>
  body: Dict
}
export interface ModelInfo {
  id: string
  name?: string
  provider?: string
  context?: number // Server-reported window; not a request parameter.
  localContext?: number // Display override. Omit to follow the server.
  manualContext?: boolean // Legacy saves put the override in context.
  maxPositionEmbeddings?: number // Architecture metadata, not a deployed context limit.
  maxInput?: number
  maxOutput?: number
  vision?: boolean
  tools?: boolean
  structured?: boolean
  thinking?: boolean
  efforts?: string[]
  price?: string
  source?: string
}
export interface Usage {
  input?: number
  output?: number
  total?: number
  reasoning?: number
  cached?: number
  cacheWrite?: number
}
export type Status = 'success' | 'truncated' | 'refused' | 'interrupted' | 'failed' | 'cancelled' | 'timeout'
export interface Piece {
  type: 'text' | 'reasoning' | 'raw'
  value: string
  replace?: boolean
}
export interface Decoded {
  text: string
  reasoning: string
  usage: Usage
  status: Status
  finish?: string
  error?: string
  tools?: unknown[]
  model?: string
  requestId?: string
  raw?: string
  streamed?: boolean
}
export interface Outcome extends Decoded {
  http?: number
  headers?: Record<string, string>
  request?: WireRequest
  first?: number
  answer?: number
  duration: number
  speed?: number
  verdict?: string
}
export interface SavedConnection extends Connection {
  id: string
  name: string
  hasKey: boolean
  recordVersion?: string
}
export interface SavedModel {
  id: string
  recordVersion?: string
  name: string
  model: string
  connectionId?: string
  provider?: string
  params: Params
  note?: string
  info?: ModelInfo
}
export interface Template extends Prompt {
  id: string
  name: string
}
export interface Library {
  revision: number
  connections: SavedConnection[]
  models: SavedModel[]
  templates: Template[]
  defaultModel?: string
  defaultTemplate?: string
  modelOrder?: string[]
  catalogOrder?: string[] // Plugin-only display preference; never changes DSH routes.
  groupOrder?: string[]
}
export type LibraryAction = { revision: number } & (
  | { op: 'context'; id: string; context?: number; localContext: number | null }
  | {
      op: 'save'
      draft: Draft
      name: string
      connectionName?: string
      note?: string
      info?: ModelInfo
      remember?: boolean
      clearKey?: boolean
      confirmShared?: boolean
    }
  | { op: 'template'; template: Template } // empty id for new
  | { op: 'delete'; kind: 'connections' | 'models' | 'templates'; id: string }
  | { op: 'defaults'; model?: string; template?: string } // complete replacement
  | { op: 'import'; data: unknown; conflict: 'skip' | 'copy' | 'overwrite' }
  | { op: 'reorder'; kind: 'models'; ids: string[] }
  | { op: 'reorder'; kind: 'groups'; ids: string[] }
  | { op: 'reorderCatalog'; ids: string[] }
)
export interface Store {
  snapshot(): Promise<Library>
  act(action: LibraryAction): Promise<Library>
  resolve(draft: Draft): Promise<Draft>
  exportData(templates: boolean): Promise<Dict>
  close(): Promise<void>
}
export interface EditorProps {
  d: Draft
  change: (patch: Partial<Draft>) => void
  t: Translate
  invalid: (key: string, message: string) => void
}
export interface PromptProps extends EditorProps {
  en: boolean
  protectPrompt: boolean
}
export interface AdvancedProps extends EditorProps {
  onRaw: (draft?: Draft) => void
  reset: () => void
  efforts?: string[]
}
export interface JsonProps {
  text: string
  t: Translate
}
