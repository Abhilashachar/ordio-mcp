import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { parametersToZodShape } from '../../src/catalog/schema.js';

describe('parametersToZodShape', () => {
  it('maps string -> z.string()', () => {
    const shape = parametersToZodShape({
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    });
    expect(shape.name).toBeInstanceOf(z.ZodType);
    expect(shape.name.safeParse('hello').success).toBe(true);
    expect(shape.name.safeParse(42).success).toBe(false);
  });

  it('maps number and integer -> z.number()', () => {
    const shape = parametersToZodShape({
      type: 'object',
      properties: { count: { type: 'number' }, age: { type: 'integer' } },
      required: ['count', 'age'],
    });
    expect(shape.count.safeParse(3.14).success).toBe(true);
    expect(shape.count.safeParse('nope').success).toBe(false);
    expect(shape.age.safeParse(30).success).toBe(true);
    expect(shape.age.safeParse('nope').success).toBe(false);
  });

  it('maps boolean -> z.boolean()', () => {
    const shape = parametersToZodShape({
      type: 'object',
      properties: { flag: { type: 'boolean' } },
      required: ['flag'],
    });
    expect(shape.flag.safeParse(true).success).toBe(true);
    expect(shape.flag.safeParse('true').success).toBe(false);
  });

  it('maps array of string -> z.array(z.string())', () => {
    const shape = parametersToZodShape({
      type: 'object',
      properties: { stationIds: { type: 'array', items: { type: 'string' } } },
      required: ['stationIds'],
    });
    expect(shape.stationIds.safeParse(['a', 'b']).success).toBe(true);
    expect(shape.stationIds.safeParse([1, 2]).success).toBe(false);
    expect(shape.stationIds.safeParse('a').success).toBe(false);
  });

  it('leaves required props non-optional', () => {
    const shape = parametersToZodShape({
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    });
    expect(shape.name.isOptional()).toBe(false);
    expect(shape.name.safeParse(undefined).success).toBe(false);
  });

  it('makes non-required props optional', () => {
    const shape = parametersToZodShape({
      type: 'object',
      properties: { notes: { type: 'string' } },
      required: [],
    });
    expect(shape.notes.isOptional()).toBe(true);
    expect(shape.notes.safeParse(undefined).success).toBe(true);
  });

  it('makes props optional when required array is absent', () => {
    const shape = parametersToZodShape({
      type: 'object',
      properties: { notes: { type: 'string' } },
    });
    expect(shape.notes.isOptional()).toBe(true);
  });

  it('applies description via .describe()', () => {
    const shape = parametersToZodShape({
      type: 'object',
      properties: { date: { type: 'string', description: 'YYYY-MM-DD' } },
      required: ['date'],
    });
    expect(shape.date.description).toBe('YYYY-MM-DD');
  });

  it('keeps description on optional props too', () => {
    const shape = parametersToZodShape({
      type: 'object',
      properties: { note: { type: 'string', description: 'a note' } },
      required: [],
    });
    expect(shape.note.description).toBe('a note');
    expect(shape.note.isOptional()).toBe(true);
  });

  it('maps string with enum -> z.enum([...])', () => {
    const shape = parametersToZodShape({
      type: 'object',
      properties: { status: { type: 'string', enum: ['scheduled', 'completed', 'cancelled'] } },
      required: ['status'],
    });
    expect(shape.status.safeParse('scheduled').success).toBe(true);
    expect(shape.status.safeParse('nonsense').success).toBe(false);
  });

  it('returns {} when parameters is undefined', () => {
    expect(parametersToZodShape()).toEqual({});
    expect(parametersToZodShape(undefined)).toEqual({});
  });

  it('returns {} when parameters has no properties', () => {
    expect(parametersToZodShape({ type: 'object' })).toEqual({});
  });

  it('keeps the shape of nested objects and lists of objects', () => {
    const shape = parametersToZodShape({
      type: 'object',
      properties: {
        lines: {
          type: 'array',
          items: { type: 'object', properties: { item: { type: 'string', description: 'Item id' }, qty: { type: 'number' }, note: { type: 'string' } }, required: ['item', 'qty'] },
        },
        days: { type: 'array', items: { type: 'string', enum: ['mon', 'tue'] } },
        grid: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
      },
      required: ['lines'],
    });
    expect(shape.lines.safeParse([{ item: 'i1', qty: 2 }]).success).toBe(true);
    expect(shape.lines.safeParse([{ item: 'i1' }]).success).toBe(false);
    expect(shape.days.safeParse(['wed']).success).toBe(false);
    expect(shape.grid.safeParse([[1, 2]]).success).toBe(true);
    // A key the schema does not list reaches the API, which can say what is wrong with it.
    expect(shape.lines.parse([{ item: 'i1', qty: 2, extra: true }])).toEqual([{ item: 'i1', qty: 2, extra: true }]);
  });

  it('serves a shapeless or unknown type as anything, without throwing', () => {
    const shape = parametersToZodShape({
      type: 'object',
      properties: { bare: { type: 'object' }, objList: { type: 'array', items: { type: 'object' } }, anyList: { type: 'array' }, weird: { type: 'somethingElse' } },
      required: ['bare'],
    });
    expect(shape.bare.safeParse('whatever').success).toBe(true);
    expect(shape.objList.safeParse([{ a: 1 }]).success).toBe(true);
    expect(shape.anyList.safeParse([1, 'a']).success).toBe(true);
    expect(shape.weird.safeParse(123).success).toBe(true);
  });

  it('does not follow a schema that nests into itself forever', () => {
    const loop: { type: string; properties: Record<string, unknown> } = { type: 'object', properties: {} };
    loop.properties.child = loop;
    expect(() => parametersToZodShape(loop as never)).not.toThrow();
  });

  it('never throws for a malformed enum (empty array)', () => {
    expect(() =>
      parametersToZodShape({
        type: 'object',
        properties: { status: { type: 'string', enum: [] } },
      }),
    ).not.toThrow();
  });
});
