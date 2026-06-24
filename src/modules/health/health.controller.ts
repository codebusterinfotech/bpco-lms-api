// src/modules/health/health.controller.ts
import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiOkResponse } from '@nestjs/swagger';
import { requestContext } from '../../common/context/async-context';

@ApiTags('health')
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({
    summary: 'Liveness + tenant-resolution probe',
    description:
      'Returns the tenant resolved from the request subdomain by TenantMiddleware. ' +
      'A non-null tenantId proves the multi-tenant request path works.',
  })
  @ApiOkResponse({
    description: 'Service is up; tenant context (if any) is echoed back.',
  })
  health() {
    const ctx = requestContext.getStore();
    return {
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      tenantId: ctx?.tenantId ?? null,
      subdomain: ctx?.subdomain ?? null,
      requestId: ctx?.requestId,
    };
  }
}
