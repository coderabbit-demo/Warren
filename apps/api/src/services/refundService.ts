import { randomUUID } from 'node:crypto';
import { subtract } from '@warren/money';
import { PaymentStatus, type Payment, type Refund } from '@warren/payments-core';
import type { ProviderV1Client } from '@warren/payments-core';
import type { Ledger } from '@warren/ledger';
import {
  NotFoundError,
  DomainError,
  RefundExceedsCaptureError,
} from '../errors.js';
import type { PaymentsRepository } from '../repositories/payments.js';
import type { RefundsRepository } from '../repositories/refunds.js';

export class RefundService {
  constructor(
    private readonly payments: PaymentsRepository,
    private readonly refunds: RefundsRepository,
    private readonly provider: ProviderV1Client,
    private readonly ledger: Ledger,
  ) {}

  async createFullRefund(
    merchantId: string,
    paymentId: string,
    reason?: string,
  ): Promise<Refund> {
    const payment = await this.payments.findByIdForMerchant(
      paymentId,
      merchantId,
    );
    if (!payment) throw new NotFoundError('payment');
    if (payment.status !== PaymentStatus.Settled || !payment.providerChargeId) {
      throw new DomainError(
        'Payment is not settled',
        409,
        'invalid_payment_state',
      );
    }
    const totalRefundedCents = await this.refunds.sumForPayment(paymentId, merchantId);
    if (totalRefundedCents > 0) {
      throw new RefundExceedsCaptureError(
        paymentId,
        totalRefundedCents + payment.capturedCents,
        payment.capturedCents,
      );
    }
    await this.provider.refund(payment.providerChargeId, payment.capturedCents);
    const refund = await this.refunds.create({
      id: randomUUID(),
      paymentId,
      merchantId,
      amountCents: payment.capturedCents,
      reason,
    });
    await this.payments.setStatus(
      paymentId,
      merchantId,
      PaymentStatus.Refunded,
      payment.capturedCents,
    );
    await this.ledger.recordStatusChange(
      paymentId,
      merchantId,
      PaymentStatus.Refunded,
      payment.capturedCents,
    );
    return refund;
  }

  async createPartialRefund(
    merchantId: string,
    paymentId: string,
    amountCents: number,
    reason?: string,
  ): Promise<Refund & { paymentStatus: Payment['status'] }> {
    const payment = await this.payments.findByIdForMerchant(
      paymentId,
      merchantId,
    );
    if (!payment) throw new NotFoundError('payment');
    if (
      (payment.status !== PaymentStatus.Settled &&
        payment.status !== PaymentStatus.PartiallyRefunded) ||
      !payment.providerChargeId
    ) {
      throw new DomainError(
        'Payment is not captured',
        409,
        'invalid_payment_state',
      );
    }
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      throw new DomainError(
        'Refund amount must be positive cents',
        400,
        'invalid_refund_amount',
      );
    }
    const totalRefundedCents = await this.refunds.sumForPayment(paymentId, merchantId);
    const remainingCents = subtract(payment.capturedCents, totalRefundedCents);
    if (amountCents > remainingCents) {
      throw new RefundExceedsCaptureError(
        paymentId,
        totalRefundedCents + amountCents,
        payment.capturedCents,
      );
    }
    await this.provider.refund(payment.providerChargeId, amountCents);
    const refund = await this.refunds.create({
      id: randomUUID(),
      paymentId,
      merchantId,
      amountCents,
      reason,
    });
    const nextStatus =
      amountCents === remainingCents
        ? PaymentStatus.Refunded
        : PaymentStatus.PartiallyRefunded;
    await this.payments.setStatus(
      paymentId,
      merchantId,
      nextStatus,
      payment.capturedCents,
    );
    await this.ledger.recordStatusChange(
      paymentId,
      merchantId,
      nextStatus,
      amountCents,
    );
    return { ...refund, paymentStatus: nextStatus };
  }

  async getRefundSummary(
    merchantId: string,
    paymentId: string,
  ): Promise<{
    paymentId: string;
    totalRefundedCents: number;
    capturedCents: number;
  }> {
    const payment = await this.payments.findByIdForMerchant(
      paymentId,
      merchantId,
    );
    if (!payment) throw new NotFoundError('payment');
    const totalRefundedCents = await this.refunds.sumForPayment(paymentId, merchantId);
    return {
      paymentId,
      totalRefundedCents,
      capturedCents: payment.capturedCents,
    };
  }
}
