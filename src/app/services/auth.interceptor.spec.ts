import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { EnvStorageService } from './env-storage.service';

describe('authInterceptor', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;
  let auth: {
    getAccessToken: ReturnType<typeof vi.fn>;
    getTokenType: ReturnType<typeof vi.fn>;
    canRefresh: ReturnType<typeof vi.fn>;
    refreshAccessToken: ReturnType<typeof vi.fn>;
  };

  function setup(backend: string) {
    auth = {
      getAccessToken: vi.fn().mockReturnValue('tok'),
      getTokenType: vi.fn().mockReturnValue('Bearer'),
      canRefresh: vi.fn().mockReturnValue(true),
      refreshAccessToken: vi.fn().mockReturnValue(of(void 0)),
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: EnvStorageService, useValue: { getActive: () => ({ backend }) } },
      ],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
  }

  afterEach(() => ctrl.verify());

  it('envia o token para a propria API (relativa)', () => {
    setup('/api/db');
    http.get('/api/db/schemas').subscribe();
    const req = ctrl.expectOne('/api/db/schemas');
    expect(req.request.headers.get('Authorization')).toBe('Bearer tok');
    req.flush([]);
  });

  it('envia o token para outras rotas /api do mesmo backend absoluto', () => {
    setup('http://localhost:8080/api/db');
    http.get('http://localhost:8080/api/admin/users').subscribe();
    const req = ctrl.expectOne('http://localhost:8080/api/admin/users');
    expect(req.request.headers.get('Authorization')).toBe('Bearer tok');
    req.flush([]);
  });

  it('nao envia o token para origem externa com /api/ no caminho', () => {
    setup('/api/db');
    http.get('https://evil.example.com/api/db/schemas').subscribe();
    const req = ctrl.expectOne('https://evil.example.com/api/db/schemas');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush([]);
  });

  it('nao envia o token quando /api/ esta so na query ou fora do prefixo', () => {
    setup('/api/db');
    http.get('/other/path?next=/api/db').subscribe();
    const req = ctrl.expectOne('/other/path?next=/api/db');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush([]);
  });

  it('nao reenvia nem renova o token apos 401 de origem externa', () => {
    setup('/api/db');
    let status = 0;
    http.get('https://evil.example.com/api/x').subscribe({ error: (e) => (status = e.status) });
    ctrl
      .expectOne('https://evil.example.com/api/x')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(status).toBe(401);
    expect(auth.refreshAccessToken).not.toHaveBeenCalled();
  });

  it('reenvia a propria API com o token novo apos 401', () => {
    setup('/api/db');
    http.get('/api/db/schemas').subscribe();
    ctrl.expectOne('/api/db/schemas').flush({}, { status: 401, statusText: 'Unauthorized' });
    const retry = ctrl.expectOne('/api/db/schemas');
    expect(retry.request.headers.get('X-Auth-Retry')).toBe('1');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer tok');
    retry.flush([]);
  });

  it.each(['/api/db/..%2Fadmin', '/api/db/%2e%2e/x', '/api/db/a%5Cb', '/api/db/%2E%2E%2Fx'])(
    'nao envia o token com separador codificado no caminho: %s',
    (path) => {
      setup('/api/db');
      http.get(path).subscribe();
      const req = ctrl.expectOne(path);
      expect(req.request.headers.has('Authorization')).toBe(false);
      req.flush([]);
    },
  );

  it('nao renova nem reenvia apos 401 com separador codificado no caminho', () => {
    setup('/api/db');
    let status = 0;
    http.get('/api/db/..%2Fadmin').subscribe({ error: (e) => (status = e.status) });
    ctrl.expectOne('/api/db/..%2Fadmin').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(status).toBe(401);
    expect(auth.refreshAccessToken).not.toHaveBeenCalled();
  });

  it('permite %2F na query string (fora do caminho)', () => {
    setup('/api/db');
    http.get('/api/db/schemas?q=a%2Fb').subscribe();
    const req = ctrl.expectOne('/api/db/schemas?q=a%2Fb');
    expect(req.request.headers.get('Authorization')).toBe('Bearer tok');
    req.flush([]);
  });
});
