import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import {
  ApiBody,
  ApiConsumes,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger'
import type { Response } from 'express'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { CurrentUser, Roles } from '../../common/auth/decorators'
import { AppError } from '../../common/errors/app-error'
import { RequestId } from '../../common/http/request-id'
import { type DataResponse, ok, type PaginatedResponse, paginated } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses, ApiPaginatedResponse } from '../../common/openapi/api-responses'
import { MediaStatus } from '../../generated/prisma/enums'
import {
  ListMediaQueryDto,
  MediaDetailDto,
  MediaFacetsDto,
  MediaListItemDto,
  MediaUploadResultDto,
  MediaUsageDto,
  UpdateMediaDto,
} from './dto/media.dto'
import { UploadMediaDto } from './dto/upload-media.dto'
import { UNCATEGORIZED } from './media.constants'
import { MediaIngestService } from './media-ingest.service'
import { MediaService } from './media.service'
import { MediaStorage } from './storage/media-storage'
import { UploadLimitInterceptor } from './upload/upload-limit.interceptor'

const uuidPipe = new ParseUUIDPipe({ version: '4', exceptionFactory: () => new AppError('NOT_FOUND', '找不到此媒體') })

@ApiTags('media')
@Controller('admin/media')
export class AdminMediaController {
  constructor(
    private readonly media: MediaService,
    private readonly ingest: MediaIngestService,
    private readonly storage: MediaStorage,
  ) {}

  @Get()
  @ApiOperation({ summary: '媒體庫列表（搜尋、分類、標籤、狀態、使用中／未引用、回收桶）' })
  @ApiPaginatedResponse(MediaListItemDto)
  @ApiErrorResponses(400, 401)
  async list(@Query() query: ListMediaQueryDto): Promise<PaginatedResponse<MediaListItemDto>> {
    const { items, meta } = await this.media.list(query)
    return paginated(items, meta)
  }

  @Get('facets')
  @ApiOperation({ summary: '篩選用的分類與標籤清單' })
  @ApiDataResponse(MediaFacetsDto)
  @ApiErrorResponses(401)
  async facets(): Promise<DataResponse<MediaFacetsDto>> {
    return ok(await this.media.facets())
  }

  @Post()
  @UseInterceptors(UploadLimitInterceptor, FileInterceptor('file'))
  @ApiOperation({
    summary: '上傳一張圖片（multipart，欄位 file）',
    description:
      '只接受實際解碼為 JPEG、PNG、WebP 的圖片；超過大小或像素上限回 413，格式不符回 415，損壞回 400。' +
      '相同檔案（SHA-256）已存在時回 200 與既有媒體（duplicate: true）；新建立回 201，處理失敗時 status 為 FAILED，可重試。',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        category: { type: 'string', description: '分類（選填）；省略時為「未分類」' },
      },
    },
  })
  @ApiDataResponse(MediaUploadResultDto, { status: 201, description: '已建立' })
  @ApiDataResponse(MediaUploadResultDto, { status: 200, description: '相同檔案已存在，回傳既有媒體' })
  @ApiErrorResponses(400, 401, 403, 413)
  async upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: UploadMediaDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
    @Res() response: Response,
  ): Promise<void> {
    if (file === undefined) throw AppError.validation({ file: ['請選擇要上傳的圖片'] }, '請選擇要上傳的圖片')
    if (!this.storage.isStagingPath(file.path)) throw new AppError('INTERNAL_ERROR')
    const result = await this.ingest.ingest({
      stagingPath: file.path,
      originalFilename: file.originalname,
      actorId: user.id,
      requestId,
      // 未選分類時與匯入一致，歸入「未分類」
      category: body.category === undefined || body.category === '' ? UNCATEGORIZED : body.category,
      auditAction: 'media.uploaded',
    })
    const media = await this.media.getDetail(result.mediaId)
    // 新建立 201、相同檔案已存在 200；狀態碼依結果決定，因此直接回應
    const payload: DataResponse<MediaUploadResultDto> = ok({
      media,
      duplicate: result.duplicate,
      message: uploadMessage(media, result.duplicate),
    })
    response.status(result.duplicate ? HttpStatus.OK : HttpStatus.CREATED).json(payload)
  }

  @Get(':id')
  @ApiOperation({ summary: '媒體詳細' })
  @ApiDataResponse(MediaDetailDto)
  @ApiErrorResponses(401, 404)
  async detail(@Param('id', uuidPipe) id: string): Promise<DataResponse<MediaDetailDto>> {
    return ok(await this.media.getDetail(id))
  }

  @Patch(':id')
  @ApiOperation({ summary: '修改名稱、分類、標籤、預設替代文字與焦點（expectedVersion 防互蓋）' })
  @ApiDataResponse(MediaDetailDto)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async update(
    @Param('id', uuidPipe) id: string,
    @Body() dto: UpdateMediaDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<MediaDetailDto>> {
    return ok(await this.media.update(id, dto, { user, requestId }))
  }

  @Get(':id/usages')
  @ApiOperation({ summary: '使用位置：引用此媒體的內容草稿與版本' })
  @ApiDataResponse(MediaUsageDto, { isArray: true })
  @ApiErrorResponses(401, 404)
  async usages(@Param('id', uuidPipe) id: string): Promise<DataResponse<MediaUsageDto[]>> {
    return ok(await this.media.usages(id))
  }

  @Get(':id/original')
  @ApiOperation({ summary: '下載原檔（需登入）' })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  @ApiOkResponse({ description: '原檔', schema: { type: 'string', format: 'binary' } })
  @ApiErrorResponses(401, 404)
  async original(
    @Param('id', uuidPipe) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const file = await this.media.openOriginal(id)
    response.setHeader('Cache-Control', 'private, no-store')
    return new StreamableFile(file.stream, {
      type: file.mime,
      length: file.size,
      disposition: attachmentDisposition(file.filename),
    })
  }

  @Post(':id/retry')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '重新處理失敗或中斷的媒體' })
  @ApiDataResponse(MediaDetailDto)
  @ApiErrorResponses(401, 403, 404, 409)
  async retry(
    @Param('id', uuidPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<MediaDetailDto>> {
    await this.ingest.retry(id, user.id, requestId)
    return ok(await this.media.getDetail(id))
  }

  @Roles('SUPERVISOR')
  @Post(':id/trash')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '移入回收桶（限管理員；有引用回 409 MEDIA_IN_USE）' })
  @ApiDataResponse(MediaDetailDto)
  @ApiErrorResponses(401, 403, 404, 409)
  async trash(
    @Param('id', uuidPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<MediaDetailDto>> {
    return ok(await this.media.trash(id, { user, requestId }))
  }

  @Roles('SUPERVISOR')
  @Post(':id/restore')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '從回收桶還原（限管理員）' })
  @ApiDataResponse(MediaDetailDto)
  @ApiErrorResponses(401, 403, 404)
  async restore(
    @Param('id', uuidPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<MediaDetailDto>> {
    return ok(await this.media.restore(id, { user, requestId }))
  }

  @Roles('SUPERVISOR')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: '永久刪除（限管理員；須先移入回收桶）',
    description: '有引用回 409 MEDIA_IN_USE；備份或還原進行中回 409 MAINTENANCE_LOCKED；未在回收桶回 409 INVALID_TRANSITION。',
  })
  @ApiNoContentResponse({ description: '已永久刪除' })
  @ApiErrorResponses(401, 403, 404, 409)
  async purge(
    @Param('id', uuidPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<void> {
    await this.media.purge(id, { user, requestId })
  }
}

function uploadMessage(media: MediaDetailDto, duplicate: boolean): string {
  if (duplicate) {
    if (media.trashedAt !== null) return `相同的檔案已在媒體庫的回收桶中（${media.title}），請到回收桶還原後再使用`
    return `相同的檔案已在媒體庫中（${media.title}），未重複建立`
  }
  if (media.status === MediaStatus.READY) return '上傳完成'
  if (media.status === MediaStatus.FAILED) return `已收到檔案，但處理失敗：${media.processingError ?? '原因不明'}，可重試`
  return '已收到檔案，處理中'
}

// RFC 6266：ASCII 後備檔名＋UTF-8 檔名
function attachmentDisposition(filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_')
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}
