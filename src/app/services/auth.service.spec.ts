import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { EnvStorageService } from './env-storage.service';
import { AuthConfig, AuthService, KEYCLOAK_FACTORY, KeycloakClient } from './auth.service';

const SSO_CONFIG: AuthConfig = {
  localLoginEnabled: false,
  keycloak: { url: 'https://sso.exemplo.com.br', realm: 'rovema', clientId: 'agroreports' },
};

const USER = {
  id: 'u1',
  name: 'Ana',
  email: 'ana@rovema.com.br',
  roles: ['ANALISTA'],
  permissions: ['REPORT_READ'],
};

function fakeJwt(expSecondsFromNow: number): string {
  const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '');
  const exp = Math.floor(Date.now() / 1000) + expSecondsFromNow;
  // Role de realm com o mesmo nome do perfil de admin: nao pode valer no agroreports.
  const payload = { exp, sub: 'kc-ana', realm_access: { roles: ['ADMIN'] } };
  return `${encode({ alg: 'RS256' })}.${encode(payload)}.assinatura`;
}

class FakeKeycloak {
  token: string | undefined = undefined;
  onTokenExpired: (() => void) | undefined = undefined;
  authenticated = false;

  init = vi
    .fn()
    .mockName('init')
    .mockImplementation(async () => {
      if (this.authenticated) this.token = fakeJwt(300);
      return this.authenticated;
    });
  login = vi.fn().mockName('login').mockResolvedValue(undefined);
  logout = vi.fn().mockName('logout').mockResolvedValue(undefined);
  updateToken = vi
    .fn()
    .mockName('updateToken')
    .mockImplementation(async () => {
      this.token = fakeJwt(600);
      return true;
    });
}

describe('AuthService com Keycloak', () => {
  beforeEach(() => {
    vi.useFakeTimers({ advanceTimeDelta: 1, shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  let service: AuthService;
  let http: HttpTestingController;
  let keycloak: FakeKeycloak;
  let factory: Mock;

  function configureModule() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: EnvStorageService, useValue: { getActive: () => ({ backend: '/api/db' }) } },
        { provide: KEYCLOAK_FACTORY, useValue: factory },
      ],
    });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  }

  beforeEach(() => {
    [
      'auth.access_token',
      'auth.refresh_token',
      'auth.token_type',
      'auth.expires_at',
      'auth.user',
      'auth.sso',
    ].forEach((key) => localStorage.removeItem(key));
    keycloak = new FakeKeycloak();
    factory = vi
      .fn()
      .mockName('factory')
      .mockReturnValue(keycloak as unknown as KeycloakClient);
    configureModule();
  });

  afterEach(() => http.verify());

  async function initializeWith(config: AuthConfig | 'erro'): Promise<{
    finished: () => boolean;
  }> {
    let finished = false;
    service.initialize().then(() => (finished = true));
    const request = http.expectOne('/api/auth/config');
    if (config === 'erro') {
      request.flush({}, { status: 503, statusText: 'Indisponivel' });
    } else {
      request.flush(config);
    }
    await vi.advanceTimersByTimeAsync(0);
    return { finished: () => finished };
  }

  async function answerMeAndCatalog() {
    http.expectOne('/api/auth/me').flush(USER);
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne('/api/admin/permissions/catalog').flush([]);
    await vi.advanceTimersByTimeAsync(0);
  }

  it('sem Keycloak no backend fica so no login local', async () => {
    const init = await initializeWith({ localLoginEnabled: true, keycloak: null });

    expect(init.finished()).toBe(true);
    expect(service.ssoEnabled()).toBe(false);
    expect(service.localLoginEnabled()).toBe(true);
    expect(factory).not.toHaveBeenCalled();
  });

  it('backend fora do ar cai para o login local', async () => {
    const init = await initializeWith('erro');

    expect(init.finished()).toBe(true);
    expect(service.ssoEnabled()).toBe(false);
    expect(service.localLoginEnabled()).toBe(true);
    expect(service.configError()).toBe(true);
  });

  it('sessao SSO aberta entra direto com o token do Keycloak e o usuario carregado', async () => {
    keycloak.authenticated = true;
    const init = await initializeWith(SSO_CONFIG);
    await answerMeAndCatalog();

    expect(init.finished()).toBe(true);
    expect(keycloak.init).toHaveBeenCalledWith(
      expect.objectContaining({ onLoad: 'check-sso', pkceMethod: 'S256' }),
    );
    expect(service.getAccessToken()).toBe(keycloak.token ?? null);
    expect(service.getRefreshToken()).toBeNull();
    expect(service.isAuthenticated()).toBe(true);
    expect(service.canRefresh()).toBe(true);
    expect(service.user()?.email).toBe(USER.email);
  });

  it('login recusado pelo backend mostra o motivo e nao deixa sessao', async () => {
    keycloak.authenticated = true;
    const init = await initializeWith(SSO_CONFIG);
    http
      .expectOne('/api/auth/me')
      .flush(
        { status: 403, message: 'O Keycloak nao confirmou o e-mail desta conta' },
        { status: 403, statusText: 'Forbidden' },
      );
    await vi.advanceTimersByTimeAsync(0);

    expect(init.finished()).toBe(true);
    expect(service.ssoError()).toContain('nao confirmou o e-mail');
    expect(service.hasSession()).toBe(false);
    expect(service.getAccessToken()).toBeNull();
  });

  it('sem login local e sem sessao SSO descarta a sessao local guardada', async () => {
    localStorage.setItem('auth.access_token', fakeJwt(300));
    localStorage.setItem('auth.user', JSON.stringify(USER));
    TestBed.resetTestingModule();
    configureModule();
    expect(service.getAccessToken()).not.toBeNull();

    await initializeWith(SSO_CONFIG);

    expect(service.getAccessToken()).toBeNull();
    expect(service.hasSession()).toBe(false);
  });

  it('renovar a sessao SSO usa o keycloak-js e nao o refresh local', async () => {
    keycloak.authenticated = true;
    await initializeWith(SSO_CONFIG);
    await answerMeAndCatalog();
    const before = service.getAccessToken();

    service.refreshAccessToken().subscribe();
    await vi.advanceTimersByTimeAsync(0);

    expect(keycloak.updateToken).toHaveBeenCalled();
    expect(service.getAccessToken()).not.toBe(before);
    http.expectNone('/api/auth/refresh');
  });

  it('sair da sessao SSO encerra a sessao no Keycloak', async () => {
    keycloak.authenticated = true;
    await initializeWith(SSO_CONFIG);
    await answerMeAndCatalog();

    service.logout().subscribe();
    await vi.advanceTimersByTimeAsync(0);

    expect(keycloak.logout).toHaveBeenCalledWith({
      redirectUri: `${window.location.origin}/login`,
    });
    expect(service.hasSession()).toBe(false);
    http.expectNone('/api/auth/logout');
  });

  it('entrar com SSO volta para a tela de login, que leva ao destino', async () => {
    await initializeWith(SSO_CONFIG);

    service.loginWithSso();
    await vi.advanceTimersByTimeAsync(0);

    expect(keycloak.login).toHaveBeenCalledWith({ redirectUri: `${window.location.origin}/login` });
  });
  it('conta recusada pelo backend consegue sair do Keycloak para trocar de conta', async () => {
    keycloak.authenticated = true;
    await initializeWith(SSO_CONFIG);
    http
      .expectOne('/api/auth/me')
      .flush({ message: 'Usuario desativado' }, { status: 403, statusText: 'Forbidden' });
    await vi.advanceTimersByTimeAsync(0);

    service.logout().subscribe();
    await vi.advanceTimersByTimeAsync(0);

    expect(keycloak.logout).toHaveBeenCalled();
  });

  it('check-sso sem resposta nao trava a abertura da aplicacao', async () => {
    keycloak.init.mockReturnValue(new Promise<boolean>(() => undefined));
    const init = await initializeWith(SSO_CONFIG);
    expect(init.finished()).toBe(false);

    await vi.advanceTimersByTimeAsync(10000);
    await vi.advanceTimersByTimeAsync(0);

    expect(init.finished()).toBe(true);
    expect(service.ssoError()).toContain('Keycloak');
    expect(service.hasSession()).toBe(false);
  });

  it('na sessao SSO o /me e a unica fonte de perfis, mesmo vazia', async () => {
    keycloak.authenticated = true;
    await initializeWith(SSO_CONFIG);
    http.expectOne('/api/auth/me').flush({ ...USER, roles: [], permissions: [] });
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne('/api/admin/permissions/catalog').flush([]);
    await vi.advanceTimersByTimeAsync(0);

    expect(service.isAdmin()).toBe(false);
    expect(service.permissions()).toEqual([]);
  });

  it('outra aba que recebe a sessao SSO renova pelo Keycloak', async () => {
    await initializeWith({ localLoginEnabled: true, keycloak: SSO_CONFIG.keycloak });
    expect(service.canRefresh()).toBe(false);

    localStorage.setItem('auth.access_token', fakeJwt(300));
    localStorage.setItem('auth.user', JSON.stringify({ ...USER, roles: [] }));
    localStorage.setItem('auth.sso', '1');
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'auth.sso', storageArea: localStorage }),
    );

    expect(service.canRefresh()).toBe(true);
    expect(service.getRefreshToken()).toBeNull();
    expect(service.isAdmin()).toBe(false);
  });

  it('renovacao automatica que falha encerra a sessao e volta ao login', async () => {
    keycloak.authenticated = true;
    await initializeWith(SSO_CONFIG);
    await answerMeAndCatalog();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    keycloak.updateToken.mockRejectedValue(new Error('sessao encerrada'));

    keycloak.onTokenExpired?.();
    await vi.advanceTimersByTimeAsync(0);

    expect(service.hasSession()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login']);
  });

  it('renovacao automatica recarrega os perfis do backend', async () => {
    keycloak.authenticated = true;
    await initializeWith(SSO_CONFIG);
    await answerMeAndCatalog();

    keycloak.onTokenExpired?.();
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne('/api/auth/me').flush({ ...USER, permissions: ['REPORT_READ', 'REPORT_RUN'] });

    expect(service.hasPermission('REPORT_RUN')).toBe(true);
  });
  it('aba sem sessao no Keycloak renova com o token que a outra aba gravou', async () => {
    await initializeWith({ localLoginEnabled: true, keycloak: SSO_CONFIG.keycloak });
    localStorage.setItem('auth.access_token', fakeJwt(20));
    localStorage.setItem('auth.user', JSON.stringify(USER));
    localStorage.setItem('auth.sso', '1');
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'auth.sso', storageArea: localStorage }),
    );

    const renewed = fakeJwt(600);
    localStorage.setItem('auth.access_token', renewed);
    let failed = false;
    service.refreshAccessToken().subscribe({ error: () => (failed = true) });
    await vi.advanceTimersByTimeAsync(0);

    expect(failed).toBe(false);
    expect(service.getAccessToken()).toBe(renewed);
    expect(keycloak.updateToken).not.toHaveBeenCalled();
  });

  it('depois de uma recusa o keycloak-js nao volta a gravar token', async () => {
    keycloak.authenticated = true;
    await initializeWith(SSO_CONFIG);
    http
      .expectOne('/api/auth/me')
      .flush({ message: 'Usuario desativado' }, { status: 403, statusText: 'Forbidden' });
    await vi.advanceTimersByTimeAsync(0);

    keycloak.onTokenExpired?.();
    await vi.advanceTimersByTimeAsync(0);

    expect(keycloak.updateToken).not.toHaveBeenCalled();
    expect(service.getAccessToken()).toBeNull();
  });

  it('logout de sessao local revoga o refresh token mesmo com o Keycloak logado', async () => {
    await initializeWith({ localLoginEnabled: true, keycloak: SSO_CONFIG.keycloak });
    service.login('ana@rovema.com.br', 'Senha-123!').subscribe();
    http.expectOne('/api/auth/login').flush({
      tokenType: 'Bearer',
      accessToken: fakeJwt(300),
      expiresInSeconds: 300,
      refreshToken: 'refresh-local',
      user: USER,
    });
    http.expectOne('/api/admin/permissions/catalog').flush([]);
    keycloak.authenticated = true;

    service.logout().subscribe();
    const request = http.expectOne('/api/auth/logout');
    expect(request.request.body).toEqual({ refreshToken: 'refresh-local' });
    request.flush(null);
    await vi.advanceTimersByTimeAsync(0);

    expect(keycloak.logout).toHaveBeenCalled();
    expect(service.hasSession()).toBe(false);
  });

  it('sem resposta do /config uma sessao SSO guardada e descartada', async () => {
    localStorage.setItem('auth.access_token', fakeJwt(300));
    localStorage.setItem('auth.user', JSON.stringify(USER));
    localStorage.setItem('auth.sso', '1');
    TestBed.resetTestingModule();
    configureModule();
    expect(service.canRefresh()).toBe(true);

    await initializeWith('erro');

    expect(service.hasSession()).toBe(false);
    expect(service.configError()).toBe(true);
  });
  it('renovacao do Keycloak que termina depois de um login local nao o sobrescreve', async () => {
    keycloak.authenticated = true;
    await initializeWith(SSO_CONFIG);
    await answerMeAndCatalog();
    let finishRenewal: (value: boolean) => void = () => undefined;
    keycloak.updateToken.mockReturnValue(
      new Promise<boolean>((resolve) => (finishRenewal = resolve)),
    );

    keycloak.onTokenExpired?.();
    await vi.advanceTimersByTimeAsync(0);
    const localToken = fakeJwt(300);
    localStorage.setItem('auth.access_token', localToken);
    localStorage.setItem('auth.refresh_token', 'refresh-local');
    localStorage.removeItem('auth.sso');
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'auth.sso', storageArea: localStorage }),
    );
    keycloak.token = fakeJwt(600);
    finishRenewal(true);
    await vi.advanceTimersByTimeAsync(0);

    expect(service.getAccessToken()).toBe(localToken);
    expect(service.getRefreshToken()).toBe('refresh-local');
    http.expectNone('/api/auth/me');
  });

  it('aba sem sessao no Keycloak segue com o token gravado enquanto ele nao vence', async () => {
    await initializeWith({ localLoginEnabled: true, keycloak: SSO_CONFIG.keycloak });
    const almostExpired = fakeJwt(20);
    localStorage.setItem('auth.access_token', almostExpired);
    localStorage.setItem('auth.user', JSON.stringify(USER));
    localStorage.setItem('auth.sso', '1');
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'auth.sso', storageArea: localStorage }),
    );

    let failed = false;
    service.refreshAccessToken().subscribe({ error: () => (failed = true) });
    await vi.advanceTimersByTimeAsync(0);

    expect(failed).toBe(false);
    expect(service.getAccessToken()).toBe(almostExpired);
  });

  it('trocar de sessao local para SSO nao publica o usuario anterior com o token novo', async () => {
    localStorage.setItem('auth.access_token', fakeJwt(300));
    localStorage.setItem('auth.refresh_token', 'refresh-local');
    localStorage.setItem('auth.user', JSON.stringify({ ...USER, email: 'local@rovema.com.br' }));
    TestBed.resetTestingModule();
    configureModule();
    keycloak.authenticated = true;

    await initializeWith({ localLoginEnabled: true, keycloak: SSO_CONFIG.keycloak });

    expect(localStorage.getItem('auth.sso')).toBe('1');
    expect(localStorage.getItem('auth.user')).toBeNull();
    expect(service.user()).toBeNull();
    await answerMeAndCatalog();
    expect(service.user()?.email).toBe(USER.email);
  });
  it('resposta atrasada do /me nao mexe numa sessao local que chegou depois', async () => {
    keycloak.authenticated = true;
    await initializeWith(SSO_CONFIG);
    await answerMeAndCatalog();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    keycloak.onTokenExpired?.();
    await vi.advanceTimersByTimeAsync(0);
    const pendingMe = http.expectOne('/api/auth/me');
    const localUser = { ...USER, email: 'local@rovema.com.br' };
    localStorage.setItem('auth.access_token', fakeJwt(300));
    localStorage.setItem('auth.refresh_token', 'refresh-local');
    localStorage.setItem('auth.user', JSON.stringify(localUser));
    localStorage.removeItem('auth.sso');
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'auth.sso', storageArea: localStorage }),
    );
    pendingMe.flush({ message: 'Usuario desativado' }, { status: 403, statusText: 'Forbidden' });
    await vi.advanceTimersByTimeAsync(0);

    expect(service.user()?.email).toBe(localUser.email);
    expect(service.getRefreshToken()).toBe('refresh-local');
    expect(navigate).not.toHaveBeenCalled();
  });
  it('/me inicial que volta depois de um login local em outra aba nao mexe nele', async () => {
    keycloak.authenticated = true;
    const init = await initializeWith(SSO_CONFIG);
    const pendingMe = http.expectOne('/api/auth/me');
    const localUser = { ...USER, email: 'local@rovema.com.br' };
    localStorage.setItem('auth.access_token', fakeJwt(300));
    localStorage.setItem('auth.refresh_token', 'refresh-local');
    localStorage.setItem('auth.user', JSON.stringify(localUser));
    localStorage.removeItem('auth.sso');
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'auth.sso', storageArea: localStorage }),
    );

    pendingMe.flush({ message: 'Usuario desativado' }, { status: 403, statusText: 'Forbidden' });
    await vi.advanceTimersByTimeAsync(0);

    expect(init.finished()).toBe(true);
    expect(service.user()?.email).toBe(localUser.email);
    expect(service.getRefreshToken()).toBe('refresh-local');
    expect(service.ssoError()).toBe('');
  });
  it('conta recusada na renovacao volta ao login com o motivo', async () => {
    keycloak.authenticated = true;
    await initializeWith(SSO_CONFIG);
    await answerMeAndCatalog();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    keycloak.onTokenExpired?.();
    await vi.advanceTimersByTimeAsync(0);
    http
      .expectOne('/api/auth/me')
      .flush(
        { message: 'Usuario desativado no agroreports' },
        { status: 403, statusText: 'Forbidden' },
      );
    await vi.advanceTimersByTimeAsync(0);

    expect(service.ssoError()).toBe('Usuario desativado no agroreports');
    expect(service.hasSession()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login']);
  });
});
