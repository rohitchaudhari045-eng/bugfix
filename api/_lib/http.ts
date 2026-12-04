import type { IncomingMessage, ServerResponse } from 'node:http'

export interface VercelRequestLike extends IncomingMessage {
  body?: unknown
}

const MAX_BODY_BYTES = 128 * 1024

export class PayloadTooLargeError extends Error {
  constructor() {
    super('Request payload exceeds maximum allowed size.')
    this.name = 'PayloadTooLargeError'
  }
}

export class InvalidJsonError extends Error {
  constructor() {
    super('Request body must be valid JSON.')
    this.name = 'InvalidJsonError'
  }
}

export async function readJsonBody(req: VercelRequestLike): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
        throw new PayloadTooLargeError()
      }
      try {
        return JSON.parse(req.body) as unknown
      } catch {
        throw new InvalidJsonError()
      }
    }
    const serialized = JSON.stringify(req.body)
    if (serialized && Buffer.byteLength(serialized, 'utf8') > MAX_BODY_BYTES) {
      throw new PayloadTooLargeError()
    }
    return req.body
  }

  const chunks: Buffer[] = []
  let totalBytes = 0

  for await (const chunk of req) {
    const bufferChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    totalBytes += bufferChunk.length
    if (totalBytes > MAX_BODY_BYTES) {
      throw new PayloadTooLargeError()
    }
    chunks.push(bufferChunk)
  }

  if (chunks.length === 0) {
    return undefined
  }

  const rawText = Buffer.concat(chunks).toString('utf8').trim()
  if (rawText.length === 0) {
    return undefined
  }

  try {
    return JSON.parse(rawText) as unknown
  } catch {
    throw new InvalidJsonError()
  }
}

export function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
): void {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.end(JSON.stringify(payload))
}
