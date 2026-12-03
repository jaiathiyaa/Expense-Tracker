import { Request, Response } from 'express';

export interface MockResponseState {
  statusCode: number;
  body: any;
  headers: Record<string, string | number>;
  sentBody: any;
}

export function createMockReq(
  overrides: Partial<Request> & { user?: { id: string } } = {}
): Request {
  return {
    body: {},
    params: {},
    query: {},
    headers: {},
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' } as any,
    ...overrides,
  } as Request;
}

export function createMockRes(): { res: Response; state: MockResponseState } {
  const state: MockResponseState = {
    statusCode: 200,
    body: undefined,
    headers: {},
    sentBody: undefined,
  };

  const res: any = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: any) {
      state.body = payload;
      return res;
    },
    send(payload: any) {
      state.sentBody = payload;
      return res;
    },
    setHeader(name: string, value: string | number) {
      state.headers[name.toLowerCase()] = value;
      return res;
    },
  };

  return { res: res as Response, state };
}
