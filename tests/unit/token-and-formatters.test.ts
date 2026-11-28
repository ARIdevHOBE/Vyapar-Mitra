import { describe, expect, it } from 'vitest';
import { formatCustomerConfirmationText, type SavedOrderSnapshot } from '@/lib/orders/formatters';
import { createSignedPreviewToken, verifySignedPreviewToken } from '@/lib/orders/token';

const SIGNING = {
  secret: 'test-signing-secret-must-be-at-least-32-bytes-long',
  keyId: 'v1',
};

describe('Preview token signing & customer confirmation formatter', () => {
  const sampleContent = {
    version: 1 as const,
    workspaceId: '11111111-1111-4111-8111-111111111111',
    draftId: '33333333-3333-4333-8333-333333333333',
    customer: {
      id: 'c1111111-1111-4111-8111-111111111101',
      name: 'Sharma Traders',
      locality: 'Park Road',
    },
    deliveryDate: '2026-11-29',
    timeInstruction: 'before 10 AM',
    deliveryAddress: '14 Park Road',
    notes: null,
    discountRequested: true,
    discountBps: 500,
    grossPaise: '17000',
    discountPaise: '850',
    totalPaise: '16150',
    lines: [
      {
        position: 1,
        productId: 'd1111111-1111-4111-8111-111111111101',
        sku: 'COLA750',
        name: 'Classic Cola 750 ml',
        variantLabel: 'Classic 750 ml',
        sellUnit: 'bottle',
        quantity: 2,
        unitPricePaise: '4000',
        grossPaise: '8000',
        discountPaise: '400',
        netPaise: '7600',
      },
      {
        position: 2,
        productId: 'd1111111-1111-4111-8111-111111111103',
        sku: 'SOAP100',
        name: 'Neem Soap 100 g',
        variantLabel: '100 g',
        sellUnit: 'pack',
        quantity: 3,
        unitPricePaise: '3000',
        grossPaise: '9000',
        discountPaise: '450',
        netPaise: '8550',
      },
    ],
  };

  it('verifies valid token, rejects tampering, rejects wrong actor, and detects expiry', () => {
    const now = new Date('2026-11-28T09:00:00+05:30');
    const created = createSignedPreviewToken(
      { actorId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', content: sampleContent, now },
      SIGNING,
    );

    const ok = verifySignedPreviewToken(
      created.token,
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      sampleContent.workspaceId,
      now,
      SIGNING,
    );
    expect(ok.isExpired).toBe(false);
    expect(ok.payload.reviewedDigest).toBe(created.reviewedDigest);

    // Tampered token fails
    const parts = created.token.split('.');
    const tampered = `${parts[0]}.${parts[1]!.slice(0, -2)}AA.${parts[2]}`;
    expect(() =>
      verifySignedPreviewToken(
        tampered,
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        sampleContent.workspaceId,
        now,
        SIGNING,
      ),
    ).toThrow();

    // Wrong actor fails
    expect(() =>
      verifySignedPreviewToken(
        created.token,
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        sampleContent.workspaceId,
        now,
        SIGNING,
      ),
    ).toThrow();

    // Expired after 11 minutes
    const later = new Date(now.getTime() + 11 * 60 * 1000);
    const expiredCheck = verifySignedPreviewToken(
      created.token,
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      sampleContent.workspaceId,
      later,
      SIGNING,
    );
    expect(expiredCheck.isExpired).toBe(true);
  });

  it('formats deterministic English confirmation text from saved snapshot', () => {
    const snapshot: SavedOrderSnapshot = {
      id: '99999999-9999-4999-8999-999999999999',
      workspaceId: sampleContent.workspaceId,
      workspaceName: 'Bharat FMCG Wholesale (Demo)',
      draftId: sampleContent.draftId,
      reviewedDigest: 'abc',
      createdBy: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      createdAt: '2026-11-28T03:35:00.000Z',
      customerId: sampleContent.customer.id,
      customerName: sampleContent.customer.name,
      customerLocality: sampleContent.customer.locality,
      deliveryDate: '2026-11-29',
      timeInstruction: 'before 10 AM',
      deliveryAddress: '14 Park Road',
      notes: null,
      discountBps: 500,
      grossPaise: '17000',
      discountPaise: '850',
      totalPaise: '16150',
      lines: sampleContent.lines.map((l, idx) => ({
        id: `line-${idx}`,
        ...l,
      })),
    };

    expect(formatCustomerConfirmationText(snapshot)).toBe(
      'Sharma Traders, order 99999999-9999-4999-8999-999999999999 is confirmed: 2 bottles Classic Cola 750 ml and 3 packs Neem Soap 100 g. Total ₹161.50 after ₹8.50 discount. Delivery 29 Nov before 10 AM at 14 Park Road.',
    );
  });
});
