import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import {
  EMERGENCY_CONFIRMATION_QUEUE,
  EmergencyConfirmationJobData,
  EmergencyEventService,
} from './emergency-event.service';

@Processor(EMERGENCY_CONFIRMATION_QUEUE)
export class EmergencyConfirmationProcessor extends WorkerHost {
  private readonly logger = new Logger(EmergencyConfirmationProcessor.name);

  constructor(private readonly emergencyEventService: EmergencyEventService) {
    super();
  }

  async process(job: Job<EmergencyConfirmationJobData>): Promise<void> {
    const { emergencyEventId } = job.data;
    this.logger.log(
      `Processing confirmation timeout for emergencyEventId=${emergencyEventId} (job=${job.id})`,
    );
    await this.emergencyEventService.handleConfirmationTimeout(emergencyEventId);
  }
}
