export async function fetchArrayBuffer(
  url: string,
  init: RequestInit | undefined,
  onProgress: (percent: number) => void,
): Promise<ArrayBuffer> {
  const response = await fetch(url, init)
  if (!response.ok) {
    throw new Error(`Failed to fetch audio: ${response.status} ${response.statusText}`)
  }

  const contentLengthHeader = response.headers.get('content-length')
  const contentLength = contentLengthHeader ? Number(contentLengthHeader) : 0
  const reader = response.body?.getReader()

  if (!reader || !contentLength) {
    const buffer = await response.arrayBuffer()
    onProgress(100)
    return buffer
  }

  const chunks: Uint8Array[] = []
  let received = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    chunks.push(value)
    received += value.byteLength
    onProgress(Math.round((received / contentLength) * 100))
  }

  const combined = new Uint8Array(received)
  let offset = 0

  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }

  onProgress(100)
  return combined.buffer
}

export async function decodeAudioData(audioData: ArrayBuffer, sampleRate: number): Promise<AudioBuffer> {
  const AudioContextCtor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioContextCtor) {
    throw new Error('AudioContext is not available in this environment')
  }

  const audioContext = new AudioContextCtor({ sampleRate })

  try {
    return await audioContext.decodeAudioData(audioData.slice(0))
  } finally {
    await audioContext.close()
  }
}
