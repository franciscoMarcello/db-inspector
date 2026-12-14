import { Component, inject, ChangeDetectionStrategy } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MatCardModule } from '@angular/material/card';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatIconButton } from '@angular/material/button';
import { AuthService } from '../../services/auth.service';
import { AppButtonComponent } from '../shared/app-button/app-button.component';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, MatCardModule, MatInputModule, MatFormFieldModule, MatIconModule, MatIconButton, AppButtonComponent],
  templateUrl: './login.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./login.component.css'],
})
export class LoginComponent {
  private auth = inject(AuthService);
  private router = inject(Router);

  readonly ssoEnabled = this.auth.ssoEnabled;
  readonly localLoginEnabled = this.auth.localLoginEnabled;
  readonly ssoError = this.auth.ssoError;
  readonly configError = this.auth.configError;
  ssoLoading = false;

  email = '';
  password = '';
  passwordVisible = false;
  loading = false;
  error = '';

  loginWithSso() {
    this.error = '';
    this.ssoLoading = true;
    this.auth.loginWithSso().catch(() => {
      this.ssoLoading = false;
      this.error = 'Nao foi possivel abrir o login do Keycloak. Tente novamente.';
    });
  }

  reload() {
    window.location.reload();
  }

  /** Sai da conta do Keycloak, para entrar com outra quando esta foi recusada. */
  switchSsoAccount() {
    this.auth.logout().subscribe();
  }

  submit() {
    this.error = '';
    const email = this.email.trim();
    const password = this.password;
    if (!email || !password) {
      this.error = 'Informe e-mail e senha.';
      return;
    }

    this.loading = true;
    this.auth.login(email, password).subscribe({
      next: () => {
        this.loading = false;
        this.router.navigate(['/schemas']);
      },
      error: (err: HttpErrorResponse) => {
        this.loading = false;
        if (err?.status === 429) {
          this.error = 'Muitas tentativas. Tente novamente em instantes.';
          return;
        }
        this.error = 'Falha no login. Verifique suas credenciais.';
      },
    });
  }
}
