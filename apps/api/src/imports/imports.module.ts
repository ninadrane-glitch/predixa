import { Module } from "@nestjs/common";
import { ImportQueueService } from "./import-queue.service.js";
import { ImportsController } from "./imports.controller.js";
import { ImportsService } from "./imports.service.js";

@Module({
  controllers: [ImportsController],
  providers: [ImportQueueService, ImportsService],
  exports: [ImportsService],
})
export class ImportsModule {}
