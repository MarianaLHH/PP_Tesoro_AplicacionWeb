import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DescargaService } from './descarga.service';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';

@Module({
  imports: [AuthModule],
  controllers: [SyncController],
  providers: [SyncService, DescargaService],
})
export class SyncModule {}
