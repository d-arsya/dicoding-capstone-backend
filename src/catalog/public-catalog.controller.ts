import { Controller, Get, Header } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CatalogService } from './catalog.service.js';
import { PublicCatalogResponseDto } from './catalog-response.dto.js';

@ApiTags('Public Catalog')
@Controller('public')
export class PublicCatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('catalog')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PublicCatalogResponseDto })
  @ApiOperation({
    operationId: 'getPublicCatalog',
    summary: 'Get the public restaurant catalog',
  })
  getCatalog() {
    return this.catalogService.getPublicCatalog();
  }
}
