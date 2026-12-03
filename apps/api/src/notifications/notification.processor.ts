import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, Optional } from '@nestjs/common';
import { DeliveryStatus, Prisma } from '@prisma/client';
import { Job } from 'bullmq';
import { MetricsService } from '../metrics/metrics.service';
import { PrismaService } from '../prisma/prisma.service';
import { FcmService } from './fcm.service';
import {
  EMERGENCY_NOTIFICATIONS_QUEUE,
  EmergencyJobData,
} from './notification.service';

export interface RecipientDeliveryOutcome {
  contactId: string;
  tokenPreview: string;
  status: 'DELIVERED' | 'FAILED';
  fcmMessageId?: string;
  error?: string;
  attemptedAt: string;
}

export interface NotificationDeliverySummary {
  totalRecipients: number;
  deliveredCount: number;
  failedCount: number;
  attemptNumber: number;
  lastAttemptAt: string;
}

function maskToken(token: string): string {
  if (token.length <= 8) {
    return '***';
  }
  return `${token.slice(0, 4)}...${token.slice(-4)}`;
}

function asMetadataRecord(
  metadata: Prisma.JsonValue | null | undefined,
): Record<string, unknown> {
  if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
    return { ...(metadata as Record<string, unknown>) };
  }
  return {};
}

function readPreviousOutcomes(
  metadata: Record<string, unknown>,
): Record<string, RecipientDeliveryOutcome> {
  const raw = metadata.deliveryOutcomes;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return { ...(raw as Record<string, RecipientDeliveryOutcome>) };
}

@Processor(EMERGENCY_NOTIFICATIONS_QUEUE)
export class NotificationProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fcmService: FcmService,
    @Optional() private readonly metricsService?: MetricsService,
  ) {
    super();
  }

  async process(job: Job<EmergencyJobData>): Promise<void> {
    const { notificationId } = job.data;

    const notification = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });

    if (!notification) {
      this.logger.warn(
        `Skipping missing notification ${notificationId} (job=${job.id})`,
      );
      return;
    }

    if (
      notification.status === DeliveryStatus.DELIVERED ||
      notification.status === DeliveryStatus.ACKNOWLEDGED
    ) {
      this.logger.log(
        `Skipping already finalized notification ${notificationId} (status=${notification.status})`,
      );
      return;
    }

    if (!this.fcmService.isConfigured()) {
      this.logger.warn(
        `Marking notification ${notificationId} FAILED: FCM not configured`,
      );
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: {
          status: DeliveryStatus.FAILED,
          failureReason: 'FCM not configured',
        },
      });
      this.metricsService?.recordBullmqJob(
        EMERGENCY_NOTIFICATIONS_QUEUE,
        'failed',
      );
      this.metricsService?.recordEmergencyNotification('failed');
      return;
    }

    const contacts = await this.prisma.emergencyContact.findMany({
      where: {
        userId: notification.userId,
        fcmToken: { not: null },
      },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });

    const targetContacts = contacts.filter(
      (c): c is typeof c & { fcmToken: string } => Boolean(c.fcmToken),
    );

    if (targetContacts.length === 0) {
      this.logger.warn(
        `Marking notification ${notificationId} FAILED: no emergency contacts with FCM token`,
      );
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: {
          status: DeliveryStatus.FAILED,
          failureReason: 'No emergency contacts with FCM token',
        },
      });
      this.metricsService?.recordBullmqJob(
        EMERGENCY_NOTIFICATIONS_QUEUE,
        'failed',
      );
      this.metricsService?.recordEmergencyNotification('failed');
      return;
    }

    const dataPayload: Record<string, string> = {
      notificationId: notification.id,
      type: notification.type,
      ...(notification.tripId ? { tripId: notification.tripId } : {}),
    };

    const existingMetadata = asMetadataRecord(notification.metadata);
    const previousOutcomes = readPreviousOutcomes(existingMetadata);
    const outcomes: Record<string, RecipientDeliveryOutcome> = {};

    let firstMessageId: string | null = notification.fcmMessageId ?? null;
    let markedSentInRun = notification.status === DeliveryStatus.SENT;
    let firstError: string | null = null;
    let deliveredCount = 0;
    let failedCount = 0;

    for (const contact of targetContacts) {
      const recipientKey = contact.id || contact.fcmToken;
      const prior = previousOutcomes[recipientKey];

      if (prior?.status === 'DELIVERED') {
        outcomes[recipientKey] = prior;
        if (!firstMessageId && prior.fcmMessageId) {
          firstMessageId = prior.fcmMessageId;
        }
        deliveredCount += 1;
        continue;
      }

      const attemptedAt = new Date().toISOString();
      try {
        const messageId = await this.fcmService.send(contact.fcmToken, {
          title: notification.title,
          body: notification.body,
          data: dataPayload,
        });

        if (!firstMessageId) {
          firstMessageId = messageId;
        }

        if (!markedSentInRun && notification.status === DeliveryStatus.PENDING) {
          markedSentInRun = true;
          await this.prisma.notification.update({
            where: { id: notificationId },
            data: {
              status: DeliveryStatus.SENT,
              fcmMessageId: firstMessageId,
            },
          });
        }

        outcomes[recipientKey] = {
          contactId: recipientKey,
          tokenPreview: maskToken(contact.fcmToken),
          status: 'DELIVERED',
          fcmMessageId: messageId,
          attemptedAt,
        };
        deliveredCount += 1;
      } catch (error: unknown) {
        const reason =
          error instanceof Error ? error.message : 'Unknown FCM error';
        this.logger.error(
          `FCM send failed for notification ${notificationId} contact=${recipientKey}: ${reason}`,
        );
        if (!firstError) {
          firstError = reason;
        }
        outcomes[recipientKey] = {
          contactId: recipientKey,
          tokenPreview: maskToken(contact.fcmToken),
          status: 'FAILED',
          error: reason,
          attemptedAt,
        };
        failedCount += 1;
      }
    }

    const attemptNumber = (job.attemptsMade ?? 0) + 1;
    const configuredAttempts =
      typeof job.opts?.attempts === 'number' ? job.opts.attempts : null;
    const hasMoreRetries =
      configuredAttempts !== null && attemptNumber < configuredAttempts;

    const deliverySummary: NotificationDeliverySummary = {
      totalRecipients: targetContacts.length,
      deliveredCount,
      failedCount,
      attemptNumber,
      lastAttemptAt: new Date().toISOString(),
    };

    const nextMetadata = {
      ...existingMetadata,
      deliveryOutcomes: outcomes,
      deliverySummary,
    } as unknown as Prisma.InputJsonValue;

    if (failedCount === 0 && deliveredCount === targetContacts.length) {
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: {
          status: DeliveryStatus.DELIVERED,
          fcmMessageId: firstMessageId,
          deliveredAt: new Date(),
          failureReason: null,
          metadata: nextMetadata,
        },
      });
      this.metricsService?.recordBullmqJob(
        EMERGENCY_NOTIFICATIONS_QUEUE,
        'completed',
      );
      this.metricsService?.recordEmergencyNotification('delivered');
      this.logger.log(
        `Notification ${notificationId} marked DELIVERED (${deliveredCount}/${targetContacts.length} recipients)`,
      );
      return;
    }

    if (deliveredCount > 0) {
      const partialReason = `Partial delivery: ${failedCount} of ${targetContacts.length} recipients failed (${firstError ?? 'FCM error'})`;
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: {
          status: DeliveryStatus.SENT,
          fcmMessageId: firstMessageId,
          deliveredAt: null,
          failureReason: partialReason,
          metadata: nextMetadata,
        },
      });

      if (hasMoreRetries) {
        this.logger.warn(
          `Notification ${notificationId} partial delivery on attempt ${attemptNumber}/${configuredAttempts}; throwing for BullMQ retry`,
        );
        throw new Error(partialReason);
      }

      this.metricsService?.recordBullmqJob(
        EMERGENCY_NOTIFICATIONS_QUEUE,
        'failed',
      );
      this.metricsService?.recordEmergencyNotification('failed');
      this.logger.error(
        `Notification ${notificationId} ended with partial delivery: ${partialReason}`,
      );
      if (configuredAttempts !== null) {
        throw new Error(partialReason);
      }
      return;
    }

    const failureReason = firstError ?? 'All FCM deliveries failed';
    if (hasMoreRetries) {
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: {
          status: DeliveryStatus.PENDING,
          failureReason,
          metadata: nextMetadata,
        },
      });
      this.logger.warn(
        `Notification ${notificationId} failed for all recipients on attempt ${attemptNumber}/${configuredAttempts}; throwing for BullMQ retry`,
      );
      throw new Error(failureReason);
    }

    await this.prisma.notification.update({
      where: { id: notificationId },
      data: {
        status: DeliveryStatus.FAILED,
        failureReason,
        metadata: nextMetadata,
      },
    });
    this.metricsService?.recordBullmqJob(
      EMERGENCY_NOTIFICATIONS_QUEUE,
      'failed',
    );
    this.metricsService?.recordEmergencyNotification('failed');
    if (configuredAttempts !== null) {
      throw new Error(failureReason);
    }
  }
}
