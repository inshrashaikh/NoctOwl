import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';
import { RedisService } from '../redis/redis.service';
import {
  INACTIVITY_QUEUE,
  InactivityJobData,
} from './inactivity.processor';

export const DEFAULT_INACTIVITY_DELAY_MS = 10 * 60 * 1000; // 10 minutes

@Injectable()
export class InactivityService {
  private readonly logger = new Logger(InactivityService.name);

  constructor(
    @InjectQueue(INACTIVITY_QUEUE)
    private readonly inactivityQueue: Queue<InactivityJobData>,
    private readonly redis: RedisService,
  ) {}

  async scheduleInactivityCheck(
    tripId: string,
    userId: string,
    delayMs: number = DEFAULT_INACTIVITY_DELAY_MS,
  ): Promise<void> {
    await this.inactivityQueue.add(
      'inactivity-check-10m',
      { tripId, userId },
      {
        jobId: `inactivity-check-${tripId}`,
        delay: delayMs,
      },
    );
    this.logger.log(
      `Scheduled inactivity check for trip=${tripId} delay=${delayMs}ms`,
    );
  }

  async markSafe(
    tripId: string,
    userId: string,
  ): Promise<{ safe: boolean; status: string; message: string }> {
    this.logger.log(`Marking trip=${tripId} as safe by user=${userId}`);

    // Set Redis flag safe-check:{tripId} with TTL 1 hour (3600s)
    await this.redis.set(`safe-check:${tripId}`, '1', 3600);
    await this.redis.set(`inactivity:safe:${tripId}`, '1', 3600);

    // Cancel pending follow-up escalation job if any
    try {
      const job1 = await this.inactivityQueue.getJob(
        `inactivity-check-15m-${tripId}`,
      );
      if (job1) {
        await job1.remove();
        this.logger.log(
          `Removed pending inactivity-check-15m job for trip=${tripId}`,
        );
      }
      const job2 = await this.inactivityQueue.getJob(
        `inactivity-escalate-${tripId}`,
      );
      if (job2) {
        await job2.remove();
        this.logger.log(
          `Removed pending inactivity-escalate job for trip=${tripId}`,
        );
      }
    } catch (err) {
      this.logger.warn(
        `Could not remove pending inactivity escalation job: ${err}`,
      );
    }

    return {
      safe: true,
      status: 'SAFE',
      message: 'Inactivity check acknowledged, escalation cancelled',
    };
  }

  async cancelInactivity(tripId: string): Promise<void> {
    try {
      const checkJob = await this.inactivityQueue.getJob(
        `inactivity-check-${tripId}`,
      );
      if (checkJob) await checkJob.remove();

      const followUp1 = await this.inactivityQueue.getJob(
        `inactivity-check-15m-${tripId}`,
      );
      if (followUp1) await followUp1.remove();

      const followUp2 = await this.inactivityQueue.getJob(
        `inactivity-escalate-${tripId}`,
      );
      if (followUp2) await followUp2.remove();
    } catch (err) {
      this.logger.warn(`Could not cancel inactivity jobs for ${tripId}: ${err}`);
    }
  }
}
