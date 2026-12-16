// Shared by the client, host and storage layer. Never carry automatic credentials between targets.
export function sensitive(name: string): boolean {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, '')
  return (
    /authorization|authentication|cookie|apikey|accesskey|subscriptionkey|secret|password|passwd|signature|credential|session|authtoken|previousresponse|conversation/.test(
      key,
    ) ||
    /(?:token|auth|key)$/.test(key) ||
    ['sig', 'pwd', 'code'].includes(key)
  )
}

export function privateHeader(name: string, value: string, key = '') {
  return (
    sensitive(name) ||
    /^\s*(?:bearer|basic)\s+\S|^\s*sk-[a-z0-9_-]{8,}/i.test(value) ||
    (!!key && value.includes(key))
  )
}
