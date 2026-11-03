import { Controller, Get } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ApiErrorResponseDto } from '../common/api-response.dto.js';
import { HealthDataDto, HealthResponseDto } from './health-response.dto.js';
import { HealthService } from './health.service.js';

@ApiTags('Status Sistem')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({
    summary: 'Periksa status API dan database',
    description: 'Menjalankan pemeriksaan baca saja pada koneksi PostgreSQL.',
  })
  @ApiOkResponse({
    type: HealthResponseDto,
    description: 'API dan database tersedia.',
  })
  @ApiServiceUnavailableResponse({
    type: ApiErrorResponseDto,
    description: 'Koneksi database tidak tersedia.',
  })
  getHealth(): Promise<HealthDataDto> {
    return this.healthService.getHealth();
  }
}
