import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';
import { EnvStorageService } from './env-storage.service';
import { catchError, switchMap, throwError } from 'rxjs';

// /config tambem vai sem token: um token velho guardado faria o backend responder 401 e o front nao
// descobriria que deve entrar pelo Keycloak.
function isAuthLoginOrRefresh(url: string): boolean {
  return /\/api\/auth\/(login|refresh|config)\b/i.test(url);
}

// O token so sai para a API configurada: mesma origem do backend e caminho dentro de /api
// (o backend configurado termina em /api/db; /api/auth e /api/admin ficam no mesmo prefixo).
function isConfiguredApiUrl(url: string, backend: string): boolean {
  // Separadores/pontos codificados continuam codificados em pathname e um proxy pode decodificar para
  // fora de /api; nesse caso o token nao vai.
  if (/%2f|%5c|%2e/i.test(url.split(/[?#]/, 1)[0])) return false;
  try {
    const target = new URL(url, window.location.origin);
    const base = new URL(backend, window.location.origin);
    const root = base.pathname.replace(/\/+$/, '').replace(/\/db$/i, '');
    return (
      target.origin === base.origin &&
      (target.pathname === root || target.pathname.startsWith(`${root}/`))
    );
  } catch {
    return false;
  }
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const backend = inject(EnvStorageService).getActive()?.backend?.trim() || '/api/db';
  const isApi = isConfiguredApiUrl(req.url, backend);
  const retried = req.headers.get('X-Auth-Retry') === '1';

  let withAuth = req;
  const access = auth.getAccessToken();
  if (access && !isAuthLoginOrRefresh(req.url) && isApi) {
    withAuth = req.clone({
      setHeaders: {
        Authorization: `${auth.getTokenType()} ${access}`,
      },
    });
  }

  return next(withAuth).pipe(
    catchError((error: unknown) => {
      const httpErr = error as HttpErrorResponse;
      if (httpErr?.status === 403) {
        const message =
          httpErr?.error?.message ||
          httpErr?.error?.error ||
          (typeof httpErr?.error === 'string' ? httpErr.error : '') ||
          'Sem permissão.';
        return throwError(
          () =>
            new HttpErrorResponse({
              headers: httpErr.headers,
              status: httpErr.status,
              statusText: httpErr.statusText,
              url: httpErr.url ?? undefined,
              error: { ...(typeof httpErr.error === 'object' && httpErr.error ? httpErr.error : {}), message },
            })
        );
      }
      if (
        httpErr?.status !== 401 ||
        retried ||
        !isApi ||
        isAuthLoginOrRefresh(req.url) ||
        !auth.canRefresh()
      ) {
        return throwError(() => error);
      }

      return auth.refreshAccessToken().pipe(
        switchMap(() => {
          const newAccess = auth.getAccessToken();
          if (!newAccess) {
            return throwError(() => error);
          }
          const retryReq = req.clone({
            setHeaders: {
              Authorization: `${auth.getTokenType()} ${newAccess}`,
              'X-Auth-Retry': '1',
            },
          });
          return next(retryReq);
        }),
        catchError((refreshErr) => {
          const status = (refreshErr as HttpErrorResponse)?.status ?? 0;
          if (status === 401 || status === 403) {
            auth.clearSession();
            router.navigate(['/login']);
          }
          return throwError(() => refreshErr);
        })
      );
    })
  );
};
