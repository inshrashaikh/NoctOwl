import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import {
  DeliveryStatus,
  EscalationTarget,
  EscalationTrigger,
  GuardianInviteStatus,
  NotificationType,
} from '@prisma/client';
import { Queue } from 'bullmq';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  EscalationJobData,
  GUARDIAN_ESCALATION_QUEUE,
} from './escalation.processor';

export interface EscalationConfig {
  push?: boolean;
  sms?: boolean;
  call?: boolean;
  smsDelay?: number;
  callDelay?: number;
}

export const DEFAULT_ESCALATION_CONFIG: EscalationConfig = {
  push: true,
  sms: true,
  call: true,
  smsDelay: 120,
  callDelay: 300,
};

@Injectable()
export class GuardianEscalationService {
  private readonly logger = new Logger(GuardianEscalationService.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(GUARDIAN_ESCALATION_QUEUE)
    private readonly escalationQueue: Queue<EscalationJobData>,
    private readonly notificationService: NotificationService,
  ) {}

  async escalate(
    userId: string,
    tripId: string | null,
    trigger: EscalationTrigger,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        guardians: {
          where: { status: GuardianInviteStatus.ACCEPTED },
          orderBy: { priority: 'asc' },
        },
      },
    });

    if (!user) {
      this.logger.warn(`Cannot escalate for non-existent user ${userId}`);
      return;
    }

    const acceptedGuardians = user.guardians.filter(
      (g) => !g.status || g.status === GuardianInviteStatus.ACCEPTED,
    );

    const config: EscalationConfig = {
      ...DEFAULT_ESCALATION_CONFIG,
      ...((user.escalationConfig as EscalationConfig) || {}),
    };

    this.logger.log(
      `Triggering guardian escalation for userId=${userId} tripId=${tripId} trigger=${trigger}`,
    );

    // 1. Push to user + guardians (FCM) — always
    if (config.push !== false) {
      await this.sendPush(userId, tripId, trigger);
    }

    // 2. SMS after smsDelay (if configured and accepted guardians exist)
    if (config.sms && acceptedGuardians.length > 0) {
      for (const guardian of acceptedGuardians) {
        await this.prisma.escalationEvent.create({
          data: {
            userId,
            tripId,
            triggerType: trigger,
            targetType: EscalationTarget.SMS,
            targetPhone: guardian.phone,
            status: DeliveryStatus.PENDING,
          },
        });
      }

      const smsDelaySeconds = config.smsDelay ?? 120;
      await this.escalationQueue.add(
        'guardian-sms',
        { userId, tripId, trigger },
        { delay: smsDelaySeconds * 1000 },
      );
      this.logger.log(
        `Queued guardian-sms job with delay=${smsDelaySeconds}s for user=${userId}`,
      );
    }

    // 3. Call after callDelay (if configured and accepted guardians exist)
    if (config.call && acceptedGuardians.length > 0) {
      for (const guardian of acceptedGuardians) {
        await this.prisma.escalationEvent.create({
          data: {
            userId,
            tripId,
            triggerType: trigger,
            targetType: EscalationTarget.CALL,
            targetPhone: guardian.phone,
            status: DeliveryStatus.PENDING,
          },
        });
      }

      const callDelaySeconds = config.callDelay ?? 300;
      await this.escalationQueue.add(
        'guardian-call',
        { userId, tripId, trigger },
        { delay: callDelaySeconds * 1000 },
      );
      this.logger.log(
        `Queued guardian-call job with delay=${callDelaySeconds}s for user=${userId}`,
      );
    }
  }

  private async sendPush(
    userId: string,
    tripId: string | null,
    trigger: EscalationTrigger,
  ): Promise<void> {
    // Record PUSH EscalationEvent with PENDING status
    const pushEvent = await this.prisma.escalationEvent.create({
      data: {
        userId,
        tripId,
        triggerType: trigger,
        targetType: EscalationTarget.PUSH,
        status: DeliveryStatus.PENDING,
      },
    });

    // Send push notification via NotificationService
    try {
      await this.notificationService.sendSystemAlert(
        userId,
        tripId,
        NotificationType.EMERGENCY,
        `Emergency Alert: ${trigger}`,
        `An emergency trigger [${trigger}] was activated. Please confirm your safety.`,
        { trigger, tripId },
      );
      await this.prisma.escalationEvent.update({
        where: { id: pushEvent.id },
        data: {
          status: DeliveryStatus.SENT,
          deliveredAt: new Date(),
        },
      });
    } catch (error) {
      this.logger.warn(`Push notification failed during escalation: ${error}`);
      await this.prisma.escalationEvent.update({
        where: { id: pushEvent.id },
        data: {
          status: DeliveryStatus.FAILED,
        },
      });
    }
  }
}
