import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { DeliveryStatus } from '@prisma/client';
import type { Request } from 'express';
import twilio from 'twilio';
import { PrismaService } from '../prisma/prisma.service';
import { TwilioWebhookController } from './twilio-webhook.controller';

describe('TwilioWebhookController', () => {
  let controller: TwilioWebhookController;
  let prisma: {
    escalationEvent: {
      findFirst: jest.Mock;
      update: jest.Mock;
    };
  };
  let configService: {
    get: jest.Mock;
  };

  const mockRequest = {
    protocol: 'https',
    get: jest.fn().mockReturnValue('api.noctowl.local'),
    originalUrl: '/webhooks/twilio/status',
  } as unknown as Request;

  beforeEach(async () => {
    prisma = {
      escalationEvent: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
    };

    configService = {
      get: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [TwilioWebhookController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    controller = module.get<TwilioWebhookController>(TwilioWebhookController);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('handleStatus', () => {
    it('updates EscalationEvent to DELIVERED when MessageStatus is delivered', async () => {
      configService.get.mockReturnValue(undefined); // No auth token configured for simple test
      prisma.escalationEvent.findFirst.mockResolvedValue({
        id: 'event-1',
        externalId: 'SM123456789',
        status: DeliveryStatus.SENT,
      });
      prisma.escalationEvent.update.mockResolvedValue({
        id: 'event-1',
        status: DeliveryStatus.DELIVERED,
      });

      const body = {
        MessageSid: 'SM123456789',
        MessageStatus: 'delivered',
        To: '+919876543210',
      };

      const result = await controller.handleStatus(body, {}, mockRequest);

      expect(result).toEqual({
        received: true,
        status: DeliveryStatus.DELIVERED,
      });
      expect(prisma.escalationEvent.findFirst).toHaveBeenCalledWith({
        where: { externalId: 'SM123456789' },
      });
      expect(prisma.escalationEvent.update).toHaveBeenCalledWith({
        where: { id: 'event-1' },
        data: expect.objectContaining({
          status: DeliveryStatus.DELIVERED,
          deliveredAt: expect.any(Date),
        }),
      });
    });

    it('updates EscalationEvent to FAILED with errorCode when MessageStatus is failed', async () => {
      configService.get.mockReturnValue(undefined);
      prisma.escalationEvent.findFirst.mockResolvedValue({
        id: 'event-2',
        externalId: 'SM999999999',
        status: DeliveryStatus.SENT,
      });
      prisma.escalationEvent.update.mockResolvedValue({
        id: 'event-2',
        status: DeliveryStatus.FAILED,
      });

      const body = {
        MessageSid: 'SM999999999',
        MessageStatus: 'failed',
        ErrorCode: '30008',
        To: '+919876543210',
      };

      const result = await controller.handleStatus(body, {}, mockRequest);

      expect(result).toEqual({
        received: true,
        status: DeliveryStatus.FAILED,
      });
      expect(prisma.escalationEvent.update).toHaveBeenCalledWith({
        where: { id: 'event-2' },
        data: expect.objectContaining({
          status: DeliveryStatus.FAILED,
          errorCode: '30008',
        }),
      });
    });

    it('updates Call EscalationEvent to DELIVERED when CallStatus is completed', async () => {
      configService.get.mockReturnValue(undefined);
      prisma.escalationEvent.findFirst.mockResolvedValue({
        id: 'event-3',
        externalId: 'CA11223344',
        status: DeliveryStatus.SENT,
      });
      prisma.escalationEvent.update.mockResolvedValue({
        id: 'event-3',
        status: DeliveryStatus.DELIVERED,
      });

      const body = {
        CallSid: 'CA11223344',
        CallStatus: 'completed',
        To: '+919876543210',
      };

      const result = await controller.handleStatus(body, {}, mockRequest);

      expect(result).toEqual({
        received: true,
        status: DeliveryStatus.DELIVERED,
      });
      expect(prisma.escalationEvent.update).toHaveBeenCalledWith({
        where: { id: 'event-3' },
        data: expect.objectContaining({
          status: DeliveryStatus.DELIVERED,
        }),
      });
    });

    it('returns { received: false } when no SID is provided', async () => {
      configService.get.mockReturnValue(undefined);

      const result = await controller.handleStatus({}, {}, mockRequest);

      expect(result).toEqual({ received: false });
      expect(prisma.escalationEvent.findFirst).not.toHaveBeenCalled();
    });

    it('verifies Twilio signature successfully when TWILIO_AUTH_TOKEN is configured', async () => {
      configService.get.mockImplementation((key: string) => {
        if (key === 'TWILIO_AUTH_TOKEN') return 'secret_token';
        if (key === 'TWILIO_STATUS_CALLBACK_URL')
          return 'https://noctowl.app/webhooks/twilio/status';
        return undefined;
      });

      const validateSpy = jest
        .spyOn(twilio, 'validateRequest')
        .mockReturnValue(true);

      prisma.escalationEvent.findFirst.mockResolvedValue({
        id: 'event-4',
        externalId: 'SM55555',
        status: DeliveryStatus.SENT,
      });

      const body = {
        MessageSid: 'SM55555',
        MessageStatus: 'delivered',
      };

      const headers = {
        'x-twilio-signature': 'valid_signature',
      };

      const result = await controller.handleStatus(body, headers, mockRequest);

      expect(result.received).toBe(true);
      expect(validateSpy).toHaveBeenCalledWith(
        'secret_token',
        'valid_signature',
        'https://noctowl.app/webhooks/twilio/status',
        body,
      );

      validateSpy.mockRestore();
    });

    it('throws ForbiddenException when TWILIO_AUTH_TOKEN is configured but signature header is missing', async () => {
      configService.get.mockImplementation((key: string) => {
        if (key === 'TWILIO_AUTH_TOKEN') return 'secret_token';
        return undefined;
      });

      await expect(
        controller.handleStatus({ MessageSid: 'SM1' }, {}, mockRequest),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws ForbiddenException when Twilio signature verification fails', async () => {
      configService.get.mockImplementation((key: string) => {
        if (key === 'TWILIO_AUTH_TOKEN') return 'secret_token';
        return undefined;
      });

      const validateSpy = jest
        .spyOn(twilio, 'validateRequest')
        .mockReturnValue(false);

      await expect(
        controller.handleStatus(
          { MessageSid: 'SM1' },
          { 'x-twilio-signature': 'invalid_sig' },
          mockRequest,
        ),
      ).rejects.toThrow(ForbiddenException);

      validateSpy.mockRestore();
    });
  });
});
