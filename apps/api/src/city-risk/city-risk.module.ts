import { Module } from "@nestjs/common";
import { CityRiskController } from "./city-risk.controller";
import { CityRiskEngineService } from "./city-risk-engine.service";
import { CityRiskService } from "./city-risk.service";
import { ProvenanceIngestionService } from "./provenance/provenance-ingestion.service";

@Module({
  controllers: [CityRiskController],
  providers: [
    CityRiskService,
    CityRiskEngineService,
    ProvenanceIngestionService,
  ],
  exports: [CityRiskService, CityRiskEngineService, ProvenanceIngestionService],
})
export class CityRiskModule {}
