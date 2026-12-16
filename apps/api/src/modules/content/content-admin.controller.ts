import { Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Post, Put, Query, UseFilters } from '@nestjs/common'
import { ApiExtraModels, ApiNoContentResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { CurrentUser, Roles } from '../../common/auth/decorators'
import { PaginationQueryDto } from '../../common/http/pagination.dto'
import { RequestId } from '../../common/http/request-id'
import { type DataResponse, ok, type PaginatedResponse } from '../../common/http/responses'
import { ApiDataResponse, ApiPaginatedResponse } from '../../common/openapi/api-responses'
import { ContentAdminService } from './content-admin.service'
import { ContentErrorFilter } from './content-errors'
import { parseKindParam } from './content-kinds'
import { ApiContentErrors, ApiEntryIdParam, ApiKindParam } from './content-openapi'
import { ContentPreviewService } from './content-preview.service'
import { ContentWorkflowService } from './content-workflow.service'
import {
  ArchiveContentDto,
  ContentEntryDetailDto,
  ContentImpactDto,
  ContentListItemDto,
  ContentListQueryDto,
  ContentPreviewDto,
  ContentPublishCheckDto,
  ContentPublishResultDto,
  ContentRevisionDetailDto,
  ContentRevisionListItemDto,
  CreateContentDto,
  DeleteContentQueryDto,
  ExpectedVersionDto,
  PublishOrderDto,
  PublishOrderResultDto,
  RestoreRevisionDto,
  SaveDraftDto,
  UnpublishContentDto,
} from './dto/admin.dto'
import { CONTENT_PAYLOAD_MODELS } from './dto/payloads.dto'

// 後台內容管理：草稿、送審、發布、下架、封存、刪除（限從未發布）、版本、排序與預覽。管理員（SUPERVISOR）專屬操作以 @Roles('SUPERVISOR') 限定（舊的 ADMIN 回 403）
@ApiTags('admin-content')
@ApiExtraModels(...CONTENT_PAYLOAD_MODELS)
@UseFilters(ContentErrorFilter)
@Controller('admin/content')
export class ContentAdminController {
  constructor(
    private readonly admin: ContentAdminService,
    private readonly workflow: ContentWorkflowService,
    private readonly preview: ContentPreviewService,
  ) {}

  @Get(':kind')
  @ApiOperation({ summary: '內容列表（篩選名稱、公開狀態、未發布變更、待審、封存；含最後編輯者）' })
  @ApiKindParam()
  @ApiPaginatedResponse(ContentListItemDto)
  @ApiContentErrors(400, 401, 404)
  async list(@Param('kind') kind: string, @Query() query: ContentListQueryDto): Promise<PaginatedResponse<ContentListItemDto>> {
    return this.admin.list(parseKindParam(kind), query)
  }

  @Post(':kind')
  @ApiOperation({ summary: '新增內容（草稿、未發布）；SERVICE 同時建立預約關閉的 booking service。單筆種類不可新增' })
  @ApiKindParam()
  @ApiDataResponse(ContentEntryDetailDto, { status: 201 })
  @ApiContentErrors(400, 401, 403, 404, 409)
  async create(
    @Param('kind') kind: string,
    @Body() dto: CreateContentDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<ContentEntryDetailDto>> {
    return ok(await this.workflow.create(parseKindParam(kind), dto, user, requestId))
  }

  @Post(':kind/publish-order')
  @HttpCode(HttpStatus.OK)
  @Roles('SUPERVISOR')
  @ApiOperation({ summary: '管理員發布排序：只複製目前公開 payload 改順序，不發布其他未審草稿；草稿順序同步更新並保留其他編輯' })
  @ApiKindParam()
  @ApiDataResponse(PublishOrderResultDto)
  @ApiContentErrors(400, 401, 403, 404, 409)
  async publishOrder(
    @Param('kind') kind: string,
    @Body() dto: PublishOrderDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<PublishOrderResultDto>> {
    return ok(await this.workflow.publishOrder(parseKindParam(kind), dto, user, requestId))
  }

  @Get(':kind/:id')
  @ApiOperation({ summary: '內容詳細：工作草稿、目前公開版本、送審狀態' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiDataResponse(ContentEntryDetailDto)
  @ApiContentErrors(401, 404)
  async detail(@Param('kind') kind: string, @Param('id') id: string): Promise<DataResponse<ContentEntryDetailDto>> {
    return ok(await this.admin.detail(parseKindParam(kind), id))
  }

  @Put(':kind/:id/draft')
  @ApiOperation({ summary: '儲存工作草稿（expectedVersion＋型別化 payload）；checkpoint=true 另建立版本。不影響公開內容' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiDataResponse(ContentEntryDetailDto)
  @ApiContentErrors(400, 401, 403, 404, 409)
  async saveDraft(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Body() dto: SaveDraftDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<ContentEntryDetailDto>> {
    return ok(await this.workflow.saveDraft(parseKindParam(kind), id, dto, user, requestId))
  }

  @Post(':kind/:id/submit')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '送審目前草稿版本；之後編輯、還原或發布會清除送審（review 變為 null）' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiDataResponse(ContentEntryDetailDto)
  @ApiContentErrors(400, 401, 403, 404, 409)
  async submit(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Body() dto: ExpectedVersionDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<ContentEntryDetailDto>> {
    return ok(await this.workflow.submit(parseKindParam(kind), id, dto, user, requestId))
  }

  @Get(':kind/:id/publish-check')
  @ApiOperation({ summary: '發布前檢查（必填缺漏、媒體未完成、失效引用、錯誤連結）；不改任何資料' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiDataResponse(ContentPublishCheckDto)
  @ApiContentErrors(401, 404)
  async publishCheck(@Param('kind') kind: string, @Param('id') id: string): Promise<DataResponse<ContentPublishCheckDto>> {
    return ok(await this.workflow.publishCheck(parseKindParam(kind), id))
  }

  @Post(':kind/:id/publish')
  @HttpCode(HttpStatus.OK)
  @Roles('SUPERVISOR')
  @ApiOperation({ summary: '管理員發布指定 expectedVersion 的草稿；未變更時回 UNCHANGED（已是目前版本）' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiDataResponse(ContentPublishResultDto)
  @ApiContentErrors(400, 401, 403, 404, 409, 422)
  async publish(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Body() dto: ExpectedVersionDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<ContentPublishResultDto>> {
    return ok(await this.workflow.publish(parseKindParam(kind), id, dto, user, requestId))
  }

  @Post(':kind/:id/unpublish')
  @HttpCode(HttpStatus.OK)
  @Roles('SUPERVISOR')
  @ApiOperation({ summary: '管理員下架（填原因），保留版本；仍被公開內容引用時回 CONTENT_IN_USE。單筆種類不可下架' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiDataResponse(ContentEntryDetailDto)
  @ApiContentErrors(400, 401, 403, 404, 409)
  async unpublish(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Body() dto: UnpublishContentDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<ContentEntryDetailDto>> {
    return ok(await this.workflow.unpublish(parseKindParam(kind), id, dto, user, requestId))
  }

  @Post(':kind/:id/archive')
  @HttpCode(HttpStatus.OK)
  @Roles('SUPERVISOR')
  @ApiOperation({ summary: '管理員封存（同時下架）；單筆種類不可封存' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiDataResponse(ContentEntryDetailDto)
  @ApiContentErrors(400, 401, 403, 404, 409)
  async archive(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Body() dto: ArchiveContentDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<ContentEntryDetailDto>> {
    return ok(await this.workflow.archive(parseKindParam(kind), id, dto, user, requestId))
  }

  @Post(':kind/:id/unarchive')
  @HttpCode(HttpStatus.OK)
  @Roles('SUPERVISOR')
  @ApiOperation({ summary: '管理員解除封存，回到未發布的草稿，不直接公開' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiDataResponse(ContentEntryDetailDto)
  @ApiContentErrors(400, 401, 403, 404, 409)
  async unarchive(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Body() dto: ExpectedVersionDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<ContentEntryDetailDto>> {
    return ok(await this.workflow.unarchive(parseKindParam(kind), id, dto, user, requestId))
  }

  @Post(':kind/:id/duplicate')
  @ApiOperation({ summary: '複製為新草稿（不沿用 slug 與公開狀態）；單筆種類不可複製' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiDataResponse(ContentEntryDetailDto, { status: 201 })
  @ApiContentErrors(401, 403, 404, 409)
  async duplicate(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<ContentEntryDetailDto>> {
    return ok(await this.workflow.duplicate(parseKindParam(kind), id, user, requestId))
  }

  @Delete(':kind/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles('SUPERVISOR')
  @ApiOperation({
    summary: '管理員永久刪除從未發布過的多筆內容（連同草稿版本與引用紀錄）',
    description:
      '只限從未發布過（firstPublishedAt 為 null）的 SERVICE／EVENT／DEITY／PRIEST；發布過的請用下架或封存。' +
      '單筆種類或發布過回 409 INVALID_TRANSITION；仍被其他內容的目前草稿或公開版本引用回 409 CONTENT_IN_USE（附 error.references）；' +
      'SERVICE 已有預約時段或預約紀錄回 409 INVALID_TRANSITION；expectedVersion 不一致回 409 EDIT_CONFLICT。',
  })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiNoContentResponse({ description: '已永久刪除' })
  @ApiContentErrors(400, 401, 403, 404, 409)
  async remove(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Query() query: DeleteContentQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<void> {
    await this.workflow.remove(parseKindParam(kind), id, query, user, requestId)
  }

  @Get(':kind/:id/impact')
  @ApiOperation({ summary: '下架／封存前的影響：目前公開引用來源與 SERVICE 的未來有效預約數' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiDataResponse(ContentImpactDto)
  @ApiContentErrors(401, 404)
  async impact(@Param('kind') kind: string, @Param('id') id: string): Promise<DataResponse<ContentImpactDto>> {
    return ok(await this.admin.impact(parseKindParam(kind), id))
  }

  @Get(':kind/:id/revisions')
  @ApiOperation({ summary: '保留的版本（新到舊）' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiPaginatedResponse(ContentRevisionListItemDto)
  @ApiContentErrors(400, 401, 404)
  async revisions(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<ContentRevisionListItemDto>> {
    return this.admin.revisions(parseKindParam(kind), id, query)
  }

  @Get(':kind/:id/revisions/:revisionId')
  @ApiOperation({ summary: '單一版本快照（比對差異用）' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiDataResponse(ContentRevisionDetailDto)
  @ApiContentErrors(401, 404)
  async revision(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Param('revisionId') revisionId: string,
  ): Promise<DataResponse<ContentRevisionDetailDto>> {
    return ok(await this.admin.revision(parseKindParam(kind), id, revisionId))
  }

  @Post(':kind/:id/restore')
  @HttpCode(HttpStatus.OK)
  @Roles('SUPERVISOR')
  @ApiOperation({ summary: '管理員將指定版本還原為新工作草稿；不改公開內容，需重新發布' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiDataResponse(ContentEntryDetailDto)
  @ApiContentErrors(400, 401, 403, 404, 409)
  async restore(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Body() dto: RestoreRevisionDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<ContentEntryDetailDto>> {
    return ok(await this.workflow.restore(parseKindParam(kind), id, dto, user, requestId))
  }

  @Get(':kind/:id/preview')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  @ApiOperation({ summary: '預覽：以草稿（或指定版本）組成與公開 API 相同形狀的資料；需登入、no-store、noindex' })
  @ApiKindParam()
  @ApiEntryIdParam()
  @ApiQuery({ name: 'revisionId', required: false, type: 'string', description: '預覽保留版本；省略為工作草稿' })
  @ApiDataResponse(ContentPreviewDto)
  @ApiContentErrors(401, 404)
  async previewEntry(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Query('revisionId') revisionId?: string,
  ): Promise<DataResponse<ContentPreviewDto>> {
    return ok(await this.preview.preview(parseKindParam(kind), id, revisionId))
  }
}
