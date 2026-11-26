import {
  Body,
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeliveryStatus } from '@prisma/client';
import type { Request } from 'express';
import twilio from 'twilio';
import { PrismaService } from '../prisma/prisma.service';

@Controller('webhooks/twilio')
export class TwilioWebhookController {
  private readonly logger = new Logger(TwilioWebhookController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  @Post('status')
  @HttpCode(HttpStatus.OK)
  async handleStatus(
    @Body() body: Record<string, any>,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Req() req: Request,
  ): Promise<{ received: boolean; status?: DeliveryStatus }> {
    const authToken =
      this.configService.get<string>('TWILIO_AUTH_TOKEN') ||
      process.env.TWILIO_AUTH_TOKEN;
    const signature = (headers['x-twilio-signature'] ||
      headers['X-Twilio-Signature']) as string | undefined;

    // Verify Twilio signature if authToken is configured
    if (authToken) {
      if (!signature) {
        this.logger.warn('Missing X-Twilio-Signature header');
        throw new ForbiddenException('Missing X-Twilio-Signature header');
      }

      const callbackUrl =
        this.configService.get<string>('TWILIO_STATUS_CALLBACK_URL') ||
        process.env.TWILIO_STATUS_CALLBACK_URL ||
        `${req.protocol}://${req.get('host')}${req.originalUrl}`;

      const isValid = twilio.validateRequest(
        authToken,
        signature,
        callbackUrl,
        body || {},
      );

      if (!isValid) {
        this.logger.warn('Invalid Twilio signature verification');
        throw new ForbiddenException('Invalid Twilio signature');
      }
    }

    const externalId =
      body?.MessageSid || body?.CallSid || body?.SmsSid || body?.sid;

    if (!externalId) {
      this.logger.warn('Twilio status callback received without SID');
      return { received: false };
    }

    const rawStatus = (
      body?.MessageStatus ||
      body?.CallStatus ||
      body?.SmsStatus ||
      ''
    ).toLowerCase();

    let deliveryStatus: DeliveryStatus = DeliveryStatus.SENT;

    if (rawStatus === 'delivered' || rawStatus === 'completed') {
      deliveryStatus = DeliveryStatus.DELIVERED;
    } else if (
      rawStatus === 'failed' ||
      rawStatus === 'undelivered' ||
      rawStatus === 'busy' ||
      rawStatus === 'no-answer' ||
      rawStatus === 'canceled'
    ) {
      deliveryStatus = DeliveryStatus.FAILED;
    } else if (
      rawStatus === 'sent' ||
      rawStatus === 'in-progress' ||
      rawStatus === 'ringing'
    ) {
      deliveryStatus = DeliveryStatus.SENT;
    } else if (rawStatus === 'queued') {
      deliveryStatus = DeliveryStatus.PENDING;
    }

    const errorCode = body?.ErrorCode ? String(body.ErrorCode) : null;

    const event = await this.prisma.escalationEvent.findFirst({
      where: { externalId },
    });

    if (event) {
      await this.prisma.escalationEvent.update({
        where: { id: event.id },
        data: {
          status: deliveryStatus,
          ...(deliveryStatus === DeliveryStatus.DELIVERED
            ? { deliveredAt: new Date() }
            : {}),
          ...(errorCode ? { errorCode } : {}),
        },
      });
      this.logger.log(
        `Updated EscalationEvent ${event.id} (SID=${externalId}) to status=${deliveryStatus}${
          errorCode ? ` errorCode=${errorCode}` : ''
        }`,
      );
    } else {
      this.logger.warn(
        `No EscalationEvent found for externalId=${externalId} (status=${deliveryStatus})`,
      );
    }

    return { received: true, status: deliveryStatus };
  }
}
