import { inject, provideAppInitializer, provideZoneChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';

import { envHeadersInterceptor } from './app/services/env-headers.interceptor';
import { authInterceptor } from './app/services/auth.interceptor';
import { AuthService } from './app/services/auth.service';
import { routes } from './app/app.routes';
import { App } from './app/app';
import { provideMonacoEditor } from 'ngx-monaco-editor-v2';
import './polyfills/randomuuid.polyfill';

bootstrapApplication(App, {
  providers: [
    provideZoneChangeDetection(),
    provideRouter(routes),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor, envHeadersInterceptor])),
    // Antes da primeira navegacao: o retorno do login no Keycloak precisa ser lido antes dos guards.
    provideAppInitializer(() => inject(AuthService).initialize()),
    // Sem baseUrl: a lib usa ./assets/monaco/min/vs, copiado do monaco-editor instalado (angular.json).
    provideMonacoEditor(),
  ],
}).catch((err) => console.error(err));
