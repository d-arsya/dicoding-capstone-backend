import { Controller, Get, Header, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiEnvelopeResponse } from '../common/api-response.swagger.js';
import { CatalogService } from './catalog.service.js';
import { PublicCatalogResponseDto } from './catalog-response.dto.js';

@ApiTags('Public Catalog')
@Controller('public/tables')
export class PublicCatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get(':tableToken/catalog')
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(PublicCatalogResponseDto)
  @ApiOperation({
    operationId: 'getPublicCatalog',
    summary: 'Get the public restaurant catalog',
  })
  getCatalog(@Param('tableToken') tableToken: string) {
    return this.catalogService.getPublicCatalog(tableToken);
  }
}
