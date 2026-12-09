import { randomUUID } from 'node:crypto'
import { createParamDecorator, type ExecutionContext } from '@nestjs/common'
import type { NextFunction, Request, Response } from 'express'

export const REQUEST_ID_HEADER = 'X-Request-Id'

// 沿用上游（web proxy）傳入的 ID 方便串接紀錄；格式不符就重新產生，避免注入紀錄內容
const VALID_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.get(REQUEST_ID_HEADER)
  const requestId = incoming !== undefined && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID()
  req.requestId = requestId
  res.setHeader(REQUEST_ID_HEADER, requestId)
  next()
}

export function getRequestId(req: Request): string {
  return req.requestId ?? 'unknown'
}

// 在 controller 取得 request ID，例如傳給 AuditService：method(@RequestId() requestId: string)
export const RequestId = createParamDecorator((_data: unknown, ctx: ExecutionContext): string =>
  getRequestId(ctx.switchToHttp().getRequest<Request>()),
)
