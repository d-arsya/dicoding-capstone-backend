import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HealthDataDto, HealthResponseDto } from './health-response.dto.js';
import { HealthService } from './health.service.js';

@ApiTags('Status Sistem')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({
    summary: 'Periksa status API, database, dan integrasi',
    description:
      'Memeriksa PostgreSQL serta provider integrasi secara paralel tanpa membocorkan credential.',
  })
  @ApiOkResponse({
    type: HealthResponseDto,
    description:
      'Pemeriksaan selesai; setiap dependency melaporkan statusnya secara independen.',
  })
  getHealth(): Promise<HealthDataDto> {
    return this.healthService.getHealth();
  }

  @Get('ping')
  @ApiOperation({
    summary: 'Liveness ping shallow',
    description:
      'Pemeriksaan ringan untuk probe latensi tanpa dependensi eksternal.',
  })
  ping() {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }
}
