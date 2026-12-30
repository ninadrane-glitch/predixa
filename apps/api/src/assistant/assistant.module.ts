import { Module } from "@nestjs/common";
import { AssistantController } from "./assistant.controller.js";
import { AssistantService } from "./assistant.service.js";
import { AssistantToolsService } from "./assistant-tools.service.js";

@Module({
  controllers: [AssistantController],
  providers: [AssistantToolsService, AssistantService],
  exports: [AssistantService, AssistantToolsService],
})
export class AssistantModule {}
