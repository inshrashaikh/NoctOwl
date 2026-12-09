import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, Optional } from '@nestjs/common';
import {
  CommuterJourneyStatus,
  DuressAlertStatus,
  EscalationTrigger,
  HealthcareBuddySessionStatus,
  NotificationType,
} from '@prisma/client';
import { Job, Queue } from 'bullmq';
import { GuardianEscalationService } from '../escalation/guardian-escalation.service';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';

export const ROLE_SAFETY_TIMERS_QUEUE = 'role-safety-timers';

export interface CommuterArrivalTimerJobData {
  journeyId: string;
  userId: string;
}

export interface HealthcareDuressTimerJobData {
  alertId: string;
  userId: string;
}

export interface HealthcareBuddyTimerJobData {
  sessionId: string;
  userId: string;
}

export type RoleSafetyTimerJobData =
  | CommuterArrivalTimerJobData
  | HealthcareDuressTimerJobData
  | HealthcareBuddyTimerJobData;

@Injectable()
@Processor(ROLE_SAFETY_TIMERS_QUEUE)
export class RoleSafetyTimersProcessor extends WorkerHost {
  private readonly logger = new Logger(RoleSafetyTimersProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(ROLE_SAFETY_TIMERS_QUEUE)
    private readonly timerQueue: Queue<RoleSafetyTimerJobData>,
    @Optional() private readonly notificationService?: NotificationService,
    @Optional() private readonly escalationService?: GuardianEscalationService,
  ) {
    super();
  }

  async process(job: Job<RoleSafetyTimerJobData>): Promise<void> {
    switch (job.name) {
      case 'commuter-arrival-due':
        await this.handleCommuterArrivalDue(
          job.data as CommuterArrivalTimerJobData,
        );
        return;
      case 'commuter-arrival-escalate':
        await this.handleCommuterArrivalEscalate(
          job.data as CommuterArrivalTimerJobData,
        );
        return;
      case 'healthcare-duress-ack-timeout':
        await this.handleHealthcareDuressAckTimeout(
          job.data as HealthcareDuressTimerJobData,
        );
        return;
      case 'healthcare-buddy-due':
        await this.handleHealthcareBuddyDue(
          job.data as HealthcareBuddyTimerJobData,
        );
        return;
      case 'healthcare-buddy-escalate':
        await this.handleHealthcareBuddyEscalate(
          job.data as HealthcareBuddyTimerJobData,
        );
        return;
    }
  }

  private async handleHealthcareDuressAckTimeout(
    data: HealthcareDuressTimerJobData,
  ): Promise<void> {
    const alert = await this.prisma.workplaceDuressAlert.findUnique({
      where: { id: data.alertId },
    });
    if (!alert || alert.status !== DuressAlertStatus.ACTIVE) {
      return;
    }
    if (alert.ackDeadlineAt.getTime() > Date.now()) {
      return;
    }

    await this.prisma.workplaceDuressAlert.update({
      where: { id: alert.id },
      data: {
        status: DuressAlertStatus.ESCALATED,
        escalatedAt: new Date(),
      },
    });

    this.logger.warn(
      `Healthcare Silent SOS ${alert.id} unacknowledged within ${alert.ackTimeoutSeconds}s; auto-escalating for user=${alert.userId}`,
    );

    if (this.escalationService) {
      await this.escalationService.escalate(
        alert.userId,
        null,
        EscalationTrigger.WORKPLACE_DURESS,
      );
    }
  }

  private async handleHealthcareBuddyDue(
    data: HealthcareBuddyTimerJobData,
  ): Promise<void> {
    const session = await this.prisma.healthcareBuddySession.findUnique({
      where: { id: data.sessionId },
    });
    if (
      !session ||
      session.status === HealthcareBuddySessionStatus.ENDED ||
      session.status === HealthcareBuddySessionStatus.ESCALATED
    ) {
      return;
    }
    if (session.nextCheckInDueAt.getTime() > Date.now()) {
      return;
    }

    await this.prisma.healthcareBuddySession.update({
      where: { id: session.id },
      data: {
        status: HealthcareBuddySessionStatus.OVERDUE,
        missedCount: { increment: 1 },
      },
    });

    if (this.notificationService) {
      await this.notificationService.sendSystemAlert(
        session.userId,
        null,
        NotificationType.RISK_WARNING,
        'Night Shift Buddy Check-In Due',
        `Scheduled check-in at ${session.workplaceName} (${session.shiftLabel}) is overdue. Confirm safe within ${session.graceMinutes} minutes.`,
        { type: 'HEALTHCARE_BUDDY_DUE', sessionId: session.id },
      );
    }

    await this.timerQueue.add(
      'healthcare-buddy-escalate',
      { sessionId: session.id, userId: session.userId },
      {
        jobId: `hc-buddy-esc-${session.id}`,
        delay: session.graceMinutes * 60 * 1000,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }

  private async handleHealthcareBuddyEscalate(
    data: HealthcareBuddyTimerJobData,
  ): Promise<void> {
    const session = await this.prisma.healthcareBuddySession.findUnique({
      where: { id: data.sessionId },
    });
    if (
      !session ||
      session.status === HealthcareBuddySessionStatus.ENDED ||
      session.status === HealthcareBuddySessionStatus.ESCALATED
    ) {
      return;
    }
    if (session.nextCheckInDueAt.getTime() > Date.now()) {
      return;
    }

    await this.prisma.healthcareBuddySession.update({
      where: { id: session.id },
      data: {
        status: HealthcareBuddySessionStatus.ESCALATED,
        escalatedAt: new Date(),
      },
    });

    this.logger.warn(
      `Healthcare buddy session ${session.id} escalated after missed check-in for user=${session.userId}`,
    );

    if (this.escalationService) {
      await this.escalationService.escalate(
        session.userId,
        null,
        EscalationTrigger.HEALTHCARE_BUDDY_MISSED_CHECKIN,
      );
    }
  }

  private async handleCommuterArrivalDue(
    data: CommuterArrivalTimerJobData,
  ): Promise<void> {
    const journey = await this.prisma.commuterJourney.findUnique({
      where: { id: data.journeyId },
    });
    if (
      !journey ||
      journey.status === CommuterJourneyStatus.ARRIVED ||
      journey.status === CommuterJourneyStatus.CANCELLED ||
      journey.status === CommuterJourneyStatus.ASSISTANCE_REQUESTED
    ) {
      return;
    }

    if (journey.expectedArrivalAt.getTime() > Date.now()) {
      return;
    }

    await this.prisma.commuterJourney.update({
      where: { id: journey.id },
      data: { status: CommuterJourneyStatus.OVERDUE },
    });

    if (this.notificationService) {
      await this.notificationService.sendSystemAlert(
        journey.userId,
        journey.linkedTripId,
        NotificationType.RISK_WARNING,
        'Arrival Confirmation Needed',
        `Expected arrival at ${journey.rendezvousPoint || journey.destinationLabel} has passed. Confirm arrival or notify guardians within ${journey.checkInGraceMinutes} minutes.`,
        { type: 'COMMUTER_ARRIVAL_DUE', journeyId: journey.id },
      );
    }

    await this.timerQueue.add(
      'commuter-arrival-escalate',
      { journeyId: journey.id, userId: journey.userId },
      {
        jobId: `cm-esc-${journey.id}`,
        delay: journey.checkInGraceMinutes * 60 * 1000,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }

  private async handleCommuterArrivalEscalate(
    data: CommuterArrivalTimerJobData,
  ): Promise<void> {
    const journey = await this.prisma.commuterJourney.findUnique({
      where: { id: data.journeyId },
    });
    if (
      !journey ||
      journey.status === CommuterJourneyStatus.ARRIVED ||
      journey.status === CommuterJourneyStatus.CANCELLED
    ) {
      return;
    }

    await this.prisma.commuterJourney.update({
      where: { id: journey.id },
      data: {
        status: CommuterJourneyStatus.ASSISTANCE_REQUESTED,
        assistedAt: new Date(),
        assistanceNote:
          journey.assistanceNote ||
          'Missed arrival check-in escalated to trusted contacts automatically.',
      },
    });

    if (this.escalationService) {
      await this.escalationService.escalate(
        journey.userId,
        journey.linkedTripId,
        EscalationTrigger.COMMUTER_MISSED_ARRIVAL,
      );
    }
  }
}
