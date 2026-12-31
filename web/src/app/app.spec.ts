import { registerLocaleData } from '@angular/common';
import {
  HttpErrorResponse,
  type HttpInterceptorFn,
  type HttpRequest,
  HttpResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import localePt from '@angular/common/locales/pt';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, throwError } from 'rxjs';
import { routes } from './app.routes';
import { expireSession } from './core/auth';
import type { Incident, LiveEvent, Site, SiteState, Village } from './core/models';

registerLocaleData(localePt);

const site: Site = {
  id: 's1',
  name: 'Correio da Ilha',
  plot: 1,
  status: 'up',
  slow: false,
  cause: null,
  statusCode: 200,
  lastCheckedAt: '2026-12-31T12:00:00.000Z',
  lastDurationMs: 150,
  certExpiresAt: null,
  intervalSeconds: 300,
  days: Array.from({ length: 90 }, () => 0),
  uptime: 1,
  url: 'https://correio.example/',
  expectedText: null,
};
const incident: Incident = {
  id: 'i1',
  siteId: 's1',
  siteName: 'Correio da Ilha',
  startedAt: '2026-12-31T12:00:12.000Z',
  endedAt: null,
  cause: 'http',
  statusCode: 503,
};
const village: Village = {
  id: 'v1',
  name: 'Vila de demonstração',
  slug: 'demo',
  published: true,
  webhookUrl: null,
  sites: [site],
  incidents: [],
};
const down: Partial<SiteState> = { status: 'down', cause: 'http', statusCode: 503 };

class FakeEventSource {
  static readonly CLOSED = 2;
  static opened: FakeEventSource[] = [];
  readyState = 1;
  closed = false;
  onopen?: () => void;
  onerror?: () => void;
  onmessage?: (event: { data: string }) => void;

  constructor(readonly url: string) {
    FakeEventSource.opened.push(this);
  }

  close(): void {
    this.closed = true;
  }
}

let requests: HttpRequest<unknown>[];
let replies: Record<string, unknown>;

const fakeApi: HttpInterceptorFn = (request) => {
  requests.push(request);
  const reply = replies[`${request.method} ${request.urlWithParams}`];
  if (reply === undefined) throw new Error(`Sem resposta para ${request.method} ${request.urlWithParams}`);
  if (typeof reply === 'number') {
    return throwError(() => new HttpErrorResponse({ status: reply, error: { message: `Erro ${reply}` } }));
  }
  return of(new HttpResponse({ body: reply }));
};

const text = (root: ParentNode | null | undefined) =>
  (root as HTMLElement | null)?.textContent?.replace(/\s+/g, ' ').trim();

const button = (root: ParentNode, label: string) =>
  [...root.querySelectorAll('button')].find((item) => text(item) === label);

const type = (page: HTMLElement, selector: string, value: string) => {
  const field = page.querySelector<HTMLInputElement>(selector);
  if (!field) throw new Error(`campo ausente: ${selector}`);
  field.value = value;
  field.dispatchEvent(new Event('input'));
};

async function visit(url: string) {
  const harness = await RouterTestingHarness.create(url);
  await harness.fixture.whenStable();
  const page = harness.fixture.nativeElement as HTMLElement;
  const receive = async (event: LiveEvent) => {
    FakeEventSource.opened.at(-1)?.onmessage?.({ data: JSON.stringify(event) });
    await harness.fixture.whenStable();
  };
  return { page, receive, settle: () => harness.fixture.whenStable() };
}

beforeEach(() => {
  requests = [];
  FakeEventSource.opened = [];
  replies = {
    'GET /api/session': { user: { id: 'u1', email: 'dona@example.com' } },
    'GET /api/public/demo': village,
    'GET /api/villages': [{ id: 'v1', name: 'Minha vila', slug: 'minha', published: false }],
    'GET /api/villages/v1': { ...village, name: 'Minha vila', slug: 'minha', published: false },
  };
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes, withComponentInputBinding()),
      provideHttpClient(withInterceptors([expireSession, fakeApi])),
      { provide: LOCALE_ID, useValue: 'pt-BR' },
    ],
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('demonstração', () => {
  it('a queda e a volta chegam na lista, no anúncio e no diário sem recarregar a página', async () => {
    const { page, receive } = await visit('/');
    expect(FakeEventSource.opened.map(({ url }) => url)).toEqual(['/api/public/demo/events']);
    expect(text(page.querySelector('.house .state'))).toBe('No ar, 150 ms');

    replies['GET /api/public/demo'] = { ...village, sites: [{ ...site, ...down }], incidents: [incident] };
    await receive({ incident: true, site: { ...site, ...down } });
    expect(text(page.querySelector('.house .state'))).toBe('Fora do ar: código HTTP 503');
    expect(text(page.querySelector('.summary'))).toBe('1 site fora do ar');
    expect(text(page.querySelector('[aria-live]'))).toBe('Correio da Ilha. Fora do ar: código HTTP 503.');
    expect(text(page.querySelector('app-logbook li'))).toContain('Ainda fora do ar: código HTTP 503');

    replies['GET /api/public/demo'] = village;
    await receive({ incident: true, site });
    expect(text(page.querySelector('[aria-live]'))).toBe('Correio da Ilha voltou ao ar.');
    expect(text(page.querySelector('.house .state'))).toBe('No ar, 150 ms');
  });

  it('sem WebGL a vila vira ilustração e a lista continua', async () => {
    const { page } = await visit('/');
    expect(page.querySelector('.view img')?.getAttribute('src')).toBe('vila-calma-estreita.webp');
    expect(page.querySelectorAll('.house')).toHaveLength(1);
  });

  it('ao retomar o contato, busca o que perdeu', async () => {
    const { page, settle } = await visit('/');
    const [source] = FakeEventSource.opened;
    source?.onerror?.();
    await settle();
    expect(text(page.querySelector('.board'))).toContain('Sem contato com o farol');
    const before = requests.length;
    source?.onopen?.();
    await settle();
    expect(requests.slice(before).map(({ url }) => url)).toEqual(['/api/public/demo']);
    expect(text(page.querySelector('.board'))).not.toContain('Sem contato com o farol');
  });

  it('onde não existe fluxo, chama a ronda e pergunta até ver a queda, e para com a aba escondida', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    replies['POST /api/beat'] = null;
    const { page, settle } = await visit('/');
    const [source] = FakeEventSource.opened;
    if (!source) throw new Error('fluxo ausente');
    source.readyState = FakeEventSource.CLOSED;
    source.onerror?.();
    replies['GET /api/public/demo'] = { ...village, sites: [{ ...site, ...down }], incidents: [incident] };
    vi.advanceTimersByTime(4000);
    await settle();
    expect(requests.some(({ method, url }) => method === 'POST' && url === '/api/beat')).toBe(true);
    expect(text(page.querySelector('.house .state'))).toBe('Fora do ar: código HTTP 503');
    expect(text(page.querySelector('.board'))).not.toContain('Sem contato com o farol');
    expect(FakeEventSource.opened).toHaveLength(1);

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const before = requests.length;
    vi.advanceTimersByTime(60_000);
    expect(requests).toHaveLength(before);
    vi.useRealTimers();
  });

  it('sair da página fecha o fluxo de eventos', async () => {
    const { settle } = await visit('/');
    await TestBed.inject(Router).navigateByUrl('/entrar');
    await settle();
    expect(FakeEventSource.opened.every(({ closed }) => closed)).toBe(true);
  });
});

describe('página pública', () => {
  it('vila não publicada vira mensagem com saída e não fica tentando o fluxo', async () => {
    replies['GET /api/public/fechada'] = 404;
    const { page } = await visit('/p/fechada');
    expect(text(page.querySelector('[role=alert] p'))).toBe('Erro 404');
    expect(page.querySelector('[role=alert] a')?.getAttribute('href')).toBe('/');
    expect(FakeEventSource.opened).toHaveLength(0);
  });

  it('não oferece edição a quem visita', async () => {
    replies['GET /api/public/demo/sites/s1/tide?range=24h'] = [];
    const { page } = await visit('/p/demo?casa=s1');
    expect(text(page.querySelector('app-house-detail h2'))).toBe('Correio da Ilha');
    expect(['Cadastrar site', 'Editar', 'Excluir'].map((label) => button(page, label))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('minha vila', () => {
  it('visitante é levado para entrar e volta depois', async () => {
    replies['GET /api/session'] = { user: null };
    await visit('/vila/v1');
    expect(TestBed.inject(Router).url).toBe('/entrar?volta=%2Fvila%2Fv1');
  });

  it('cadastra o site e completa o https que faltou', async () => {
    replies['POST /api/villages/v1/sites'] = { id: 's2' };
    const { page, settle } = await visit('/vila');
    button(page, 'Cadastrar site')?.click();
    await settle();
    type(page, '#site-name', 'Loja');
    type(page, '#site-url', 'loja.example');
    await settle();
    page.querySelector('app-site-form form')?.dispatchEvent(new Event('submit'));
    await settle();
    expect(requests.find(({ method }) => method === 'POST')?.body).toEqual({
      name: 'Loja',
      url: 'https://loja.example',
      intervalMinutes: 5,
      expectedText: '',
    });
    expect(page.querySelector<HTMLDialogElement>('app-site-form dialog')?.open).toBe(false);
    expect(TestBed.inject(Router).url).toContain('casa=s2');
  });

  it('recusa da API aparece no formulário sem perder o que foi digitado', async () => {
    replies['POST /api/villages/v1/sites'] = 400;
    const { page, settle } = await visit('/vila');
    button(page, 'Cadastrar site')?.click();
    await settle();
    type(page, '#site-url', 'http://10.0.0.1');
    page.querySelector('app-site-form form')?.dispatchEvent(new Event('submit'));
    await settle();
    expect(text(page.querySelector('app-site-form [role=alert]'))).toBe('Erro 400');
    expect(page.querySelector<HTMLInputElement>('#site-url')?.value).toBe('http://10.0.0.1');
  });

  it('quem apagou todas as vilas consegue abrir outra', async () => {
    replies['GET /api/villages'] = [];
    replies['POST /api/villages'] = { id: 'v1', name: 'Minha vila', slug: 'minha', published: false };
    const { page, settle } = await visit('/vila');
    type(page, '#first-village', 'Minha vila');
    page.querySelector('app-name-form form')?.dispatchEvent(new Event('submit'));
    await settle();
    expect(TestBed.inject(Router).url).toBe('/vila/v1');
  });

  it('excluir só acontece depois de confirmar', async () => {
    replies['GET /api/sites/s1/tide?range=24h'] = [];
    replies['DELETE /api/sites/s1'] = null;
    const { page, settle } = await visit('/vila?casa=s1');
    button(page, 'Excluir')?.click();
    await settle();
    expect(requests.some(({ method }) => method === 'DELETE')).toBe(false);
    const dialog = page.querySelector<HTMLDialogElement>('app-confirm-dialog dialog');
    if (!dialog) throw new Error('confirmação ausente');
    dialog.returnValue = 'yes';
    dialog.dispatchEvent(new Event('close'));
    await settle();
    expect(requests.some(({ method, url }) => method === 'DELETE' && url === '/api/sites/s1')).toBe(true);
  });

  it('consulta que chega no meio não apaga o webhook digitado, e o segredo aparece ao salvar', async () => {
    replies['PUT /api/villages/v1/webhook'] = { url: 'https://avisos.example/', secret: 'vigia_abc' };
    const { page, receive, settle } = await visit('/vila');
    type(page, '#webhook-url', 'https://avisos.example/');
    await receive({ incident: false, site: { ...site, lastDurationMs: 180 } });
    replies['GET /api/villages/v1'] = { ...village, webhookUrl: 'https://avisos.example/' };
    page.querySelector('app-village-settings form')?.dispatchEvent(new Event('submit'));
    await settle();
    expect(requests.find(({ method }) => method === 'PUT')?.body).toEqual({ url: 'https://avisos.example/' });
    expect(text(page.querySelector('.secret code'))).toBe('vigia_abc');
  });
});
