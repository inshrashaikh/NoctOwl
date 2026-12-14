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
    if (job.name === 'prune-trip-locations') {
      const days = job.data.retentionDays ?? 7;
      const pruned =
        await this.emergencyEventService.pruneExpiredTripLocations(days);
      this.logger.log(
        `Pruned ${pruned} expired TripLocation rows (older than ${days}d)`,
      );
      return;
    }

    const { emergencyEventId } = job.data;
    if (!emergencyEventId) {
      this.logger.warn(`Skipping confirmation timeout job without ID (job=${job.id})`);
      return;
    }
    this.logger.log(
      `Processing confirmation timeout for emergencyEventId=${emergencyEventId} (job=${job.id})`,
    );
    await this.emergencyEventService.handleConfirmationTimeout(emergencyEventId);
  }
}
