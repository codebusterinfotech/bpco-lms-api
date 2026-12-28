import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AssignDesignationDto, ListAssignmentsDto, ListPlacesDto } from '../dto/user-designations.dto';
import { UserDesignationsService } from '../services/user-designations.service';

/** SW48: which designation a person holds in which place (mandal, xetra, zone, region). Admins only. */
@ApiTags('designations')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin')
export class UserDesignationsController {
  constructor(private readonly svc: UserDesignationsService) {}

  @Get('designation-assignments')
  @ApiOperation({ summary: 'People with all their designations (search, filter, paginate)' })
  overview(@Query() query: ListAssignmentsDto) {
    return this.svc.overview(query);
  }

  @Get('places')
  @ApiOperation({ summary: "Find places of the company's list, 50 at most" })
  places(@Query() query: ListPlacesDto) {
    return this.svc.places(query);
  }

  @Get('users/:id/designations')
  @ApiOperation({ summary: 'The designations of a person, the highest first' })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }

  @Post('users/:id/designations')
  @HttpCode(200)
  @ApiOperation({ summary: 'Give a person a designation in one or more places' })
  assign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDesignationDto) {
    return this.svc.assign(id, dto);
  }

  @Delete('users/:id/designations/:placeId/:designationId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Take a designation in a place away from a person' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('placeId', ParseIntPipe) placeId: number,
    @Param('designationId', ParseIntPipe) designationId: number,
  ) {
    return this.svc.remove(id, placeId, designationId);
  }
}
