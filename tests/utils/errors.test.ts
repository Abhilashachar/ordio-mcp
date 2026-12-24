import { describe, it, expect } from 'vitest';
import { OrdioApiError, mcpError, mcpSuccess, buildApiError, withErrorHandling } from '../../src/utils/errors.js';

describe('mcpError', () => {
  it('returns error response with isError flag', () => {
    const result = mcpError('Something went wrong');
    expect(result.isError).toBe(true);
    expect(result.content[0].type).toBe('text');
    expect(result.content[0].text).toBe('Something went wrong');
  });
});

describe('mcpSuccess', () => {
  it('returns success response without isError', () => {
    const result = mcpSuccess('All good');
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toBe('All good');
  });
});

describe('buildApiError', () => {
  it('creates OrdioApiError with status and message', () => {
    const err = buildApiError(404, { message: 'Not found' });
    expect(err).toBeInstanceOf(OrdioApiError);
    expect(err.statusCode).toBe(404);
    expect(err.message).toBe('Not found');
    expect(err.suggestion).toContain('not found');
  });

  it('provides suggestion for 401', () => {
    const err = buildApiError(401, { message: 'Unauthorized' });
    expect(err.suggestion).toContain('Reconnect ordio');
  });

  it('403 names the role, not the sign-in', () => {
    const { suggestion } = buildApiError(403, { message: 'Forbidden' });
    expect(suggestion).toContain('role');
    expect(suggestion).not.toContain('sign-in');
  });

  it('an inactive location is reported without a sales message', () => {
    const err = buildApiError(403, { error: 'Subscription required', message: 'Your trial has expired. Please subscribe to continue.' });
    expect(`${err.message} ${err.suggestion}`).not.toMatch(/subscri|trial|upgrade/i);
    expect(err.message).toContain('not active');
  });

  it('provides suggestion for 429', () => {
    const err = buildApiError(429, { message: 'Too many requests' });
    expect(err.suggestion).toContain('Rate limited');
  });

  it('handles 500 errors', () => {
    const err = buildApiError(500, { message: 'Internal error' });
    expect(err.suggestion).toContain('Server error');
  });

  it('falls back to HTTP status when no message', () => {
    const err = buildApiError(400, {});
    expect(err.message).toBe('HTTP 400');
  });
});

describe('withErrorHandling', () => {
  it('passes through successful results', async () => {
    const result = await withErrorHandling(async () => mcpSuccess('works'));
    expect(result.content[0].text).toBe('works');
    expect(result.isError).toBeUndefined();
  });

  it('catches OrdioApiError and returns actionable mcpError', async () => {
    const result = await withErrorHandling(async () => {
      throw new OrdioApiError('Item not found', 404, undefined, 'Use list tool');
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Item not found');
    expect(result.content[0].text).toContain('Use list tool');
  });

  it('catches generic errors', async () => {
    const result = await withErrorHandling(async () => {
      throw new Error('network failure');
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('network failure');
  });

  it('says a timed-out change may have gone through, so it is not blindly repeated', async () => {
    const result = await withErrorHandling(async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/may still have gone through: check before trying again/);
  });
});
