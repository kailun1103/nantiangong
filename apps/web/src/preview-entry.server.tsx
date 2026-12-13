import { ServerRouter, type EntryContext } from 'react-router'
import { renderToReadableStream } from 'react-dom/server'
export { previewRequest } from './lib/preview-request.server'

export default async function handleRequest(request: Request, status: number, headers: Headers, context: EntryContext) {
  headers.set('Content-Type', 'text/html; charset=utf-8')
  const stream = request.method === 'HEAD' ? null : await renderToReadableStream(
    <ServerRouter context={context} url={request.url} />,
    { signal: request.signal },
  )
  return new Response(stream, { status, headers })
}
