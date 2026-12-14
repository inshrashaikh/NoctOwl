import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeliveryStatus,
  EscalationTarget,
  EscalationTrigger,
  GuardianInviteStatus,
} from '@prisma/client';
import { Job } from 'bullmq';
import twilio from 'twilio';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

export const GUARDIAN_ESCALATION_QUEUE = 'guardian-escalation-queue';

export interface EscalationJobData {
  userId: string;
  tripId: string | null;
  trigger: EscalationTrigger;
}

@Processor(GUARDIAN_ESCALATION_QUEUE)
export class EscalationProcessor extends WorkerHost {
  private readonly logger = new Logger(EscalationProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly redis: RedisService,
  ) {
    super();
  }

  async process(job: Job<EscalationJobData>): Promise<void> {
    const { userId, tripId, trigger } = job.data;
    const targetType =
      job.name === 'guardian-call'
        ? EscalationTarget.CALL
        : EscalationTarget.SMS;

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        guardians: {
          where: { status: GuardianInviteStatus.ACCEPTED },
          orderBy: { priority: 'asc' },
        },
      },
    });

    const acceptedGuardians = (user?.guardians ?? []).filter(
      (g) => !g.status || g.status === GuardianInviteStatus.ACCEPTED,
    );

    if (!user || acceptedGuardians.length === 0) {
      this.logger.warn(
        `No accepted guardians found for escalation userId=${userId} (job=${job.id})`,
      );
      return;
    }

    if (tripId) {
      const isCancelled = await this.redis.get(`escalation:cancelled:${tripId}`);
      if (isCancelled) {
        this.logger.log(
          `Escalation cancelled for trip=${tripId}. Marking pending events as SKIPPED.`,
        );
        for (const guardian of acceptedGuardians) {
          const pendingEvent = await this.prisma.escalationEvent.findFirst({
            where: {
              userId,
              tripId,
              targetType,
              targetPhone: guardian.phone,
              status: DeliveryStatus.PENDING,
            },
          });
          if (pendingEvent) {
            await this.prisma.escalationEvent.update({
              where: { id: pendingEvent.id },
              data: { status: DeliveryStatus.SKIPPED },
            });
          }
        }
        return;
      }
    }

    const accountSid = this.configService.get<string>('TWILIO_ACCOUNT_SID');
    const authToken = this.configService.get<string>('TWILIO_AUTH_TOKEN');
    const fromPhone =
      this.configService.get<string>('TWILIO_FROM_NUMBER') ||
      this.configService.get<string>('TWILIO_PHONE_NUMBER');

    const twilioConfigured = !!(accountSid && authToken && fromPhone);
    let twilioClient: ReturnType<typeof twilio> | null = null;
    if (twilioConfigured) {
      try {
        twilioClient = twilio(accountSid, authToken);
      } catch (e) {
        this.logger.error(`Failed to initialize Twilio client: ${e}`);
      }
    } else {
      this.logger.warn(
        `Twilio not configured (SID, Auth Token, or TWILIO_FROM_NUMBER missing). Marking ${targetType} escalation as FAILED`,
      );
    }

    for (const guardian of acceptedGuardians) {
      const pendingEvent = await this.prisma.escalationEvent.findFirst({
        where: {
          userId,
          tripId,
          targetType,
          targetPhone: guardian.phone,
          status: DeliveryStatus.PENDING,
        },
      });

      if (!twilioConfigured || !twilioClient || !fromPhone) {
        if (pendingEvent) {
          await this.prisma.escalationEvent.update({
            where: { id: pendingEvent.id },
            data: { status: DeliveryStatus.FAILED },
          });
        } else {
          await this.prisma.escalationEvent.create({
            data: {
              userId,
              tripId,
              triggerType: trigger,
              targetType,
              targetPhone: guardian.phone,
              status: DeliveryStatus.FAILED,
            },
          });
        }
        continue;
      }

      try {
        const statusCallbackUrl =
          this.configService.get<string>('TWILIO_STATUS_CALLBACK_URL') ||
          process.env.TWILIO_STATUS_CALLBACK_URL;
        if (targetType === EscalationTarget.SMS) {
          const message = await twilioClient.messages.create({
            body: `NoctOwl Alert: Emergency trigger [${trigger}] for ${user.name || user.phone}. Please check on them immediately.`,
            from: fromPhone,
            to: guardian.phone,
            ...(statusCallbackUrl ? { statusCallback: statusCallbackUrl } : {}),
          });

          if (pendingEvent) {
            await this.prisma.escalationEvent.update({
              where: { id: pendingEvent.id },
              data: {
                status: DeliveryStatus.SENT,
                externalId: message.sid,
                deliveredAt: new Date(),
              },
            });
          } else {
            await this.prisma.escalationEvent.create({
              data: {
                userId,
                tripId,
                triggerType: trigger,
                targetType,
                targetPhone: guardian.phone,
                status: DeliveryStatus.SENT,
                externalId: message.sid,
                deliveredAt: new Date(),
              },
            });
          }
          this.logger.log(
            `Sent Twilio SMS to guardian ${guardian.phone} (SID=${message.sid})`,
          );
        } else {
          const call = await twilioClient.calls.create({
            twiml: `<Response><Say>NoctOwl Emergency Alert. An emergency ${trigger} alert was detected for ${user.name || user.phone}. Please check on them immediately.</Say></Response>`,
            from: fromPhone,
            to: guardian.phone,
            ...(statusCallbackUrl ? { statusCallback: statusCallbackUrl } : {}),
          });

          if (pendingEvent) {
            await this.prisma.escalationEvent.update({
              where: { id: pendingEvent.id },
              data: {
                status: DeliveryStatus.SENT,
                externalId: call.sid,
                deliveredAt: new Date(),
              },
            });
          } else {
            await this.prisma.escalationEvent.create({
              data: {
                userId,
                tripId,
                triggerType: trigger,
                targetType,
                targetPhone: guardian.phone,
                status: DeliveryStatus.SENT,
                externalId: call.sid,
                deliveredAt: new Date(),
              },
            });
          }
          this.logger.log(
            `Initiated Twilio call to guardian ${guardian.phone} (SID=${call.sid})`,
          );
        }
      } catch (err: unknown) {
        this.logger.error(
          `Twilio ${targetType} failed for guardian ${guardian.phone}: ${err instanceof Error ? err.message : 'Unknown'}`,
        );
        if (pendingEvent) {
          await this.prisma.escalationEvent.update({
            where: { id: pendingEvent.id },
            data: { status: DeliveryStatus.FAILED },
          });
        } else {
          await this.prisma.escalationEvent.create({
            data: {
              userId,
              tripId,
              triggerType: trigger,
              targetType,
              targetPhone: guardian.phone,
              status: DeliveryStatus.FAILED,
            },
          });
        }
      }
    }
  }
}
