import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { tap } from 'rxjs/operators';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import {
  apiErrorMessage,
  buildSchedulePayload,
  EmailScheduleDialogComponent,
  EmailScheduleResult,
} from './email-schedule-dialog';
import {
  DbInspectorService,
  ApiEmailSchedule,
  ReportParamValue,
  EmailScheduleExecution,
  ScheduleFrequency,
  ScheduleSource,
} from '../../services/db-inspector.service';
import { AuthService } from '../../services/auth.service';
import { AppButtonComponent } from '../shared/app-button/app-button.component';
import {
  MultiSelectOption,
  ReportsMultiSelectComponent,
} from '../reports/controls/multi-select/reports-multi-select.component';

type EmailSchedule = {
  id: string;
  source: ScheduleSource;
  frequency: ScheduleFrequency;
  monthDay: number | null;
  reportParams: Record<string, ReportParamValue>;
  pdfMode?: 'report' | 'scheduled_sql';
  createdBy: string | null;
  canReadExecutions: boolean;
  sql: string;
  secondSql?: string;
  compareWithSap?: boolean;
  comparisonKey?: string;
  comparisonTolerances?: Record<string, number>;
  comparisonTolerancePercents?: Record<string, number>;
  comparisonColumns?: string[];
  comparisonIgnoreColumns?: string[];
  comparisonGroupBy?: string;
  comparisonValueColumn?: string;
  comparisonTopN?: number;
  sendOnlyIfDifferent?: boolean;
  comparisonTitle?: string;
  comparisonNote?: string;
  to: string;
  cc: string;
  subject: string;
  message?: string;
  reportId?: string;
  attachPdf?: boolean;
  pdfTitle?: string;
  pdfSubtitle?: string;
  pdfIncludeSummary?: boolean;
  pdfMaxRows?: number;
  attachXlsx?: boolean;
  time: string;
  days: string[];
  active: boolean;
  status?: string;
  nextRun?: string;
};

@Component({
  selector: 'app-email-schedules',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    MatDialogModule,
    MatSnackBarModule,
    AppButtonComponent,
    ReportsMultiSelectComponent,
  ],
  templateUrl: './email-schedules.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./email-schedules.component.css'],
})
export class EmailSchedulesComponent implements OnInit {
  schedules: EmailSchedule[] = [];
  filter = '';
  sendingNowIds = new Set<string>();
  sortBy: 'nextRun' | 'name' | 'status' = 'nextRun';
  sortDirection: 'asc' | 'desc' = 'asc';
  openMenuId: string | null = null;
  openExecutionsId: string | null = null;
  executions: {
    items: EmailScheduleExecution[];
    page: number;
    total: number;
    loading: boolean;
    error: string;
  } = { items: [], page: 0, total: 0, loading: false, error: '' };
  readonly executionsPageSize = 20;

  readonly sortByOptions: MultiSelectOption[] = [
    { value: 'nextRun', label: 'Ordenar: proxima execucao' },
    { value: 'name', label: 'Ordenar: nome' },
    { value: 'status', label: 'Ordenar: status' },
  ];
  readonly sortDirectionOptions: MultiSelectOption[] = [
    { value: 'asc', label: 'Crescente' },
    { value: 'desc', label: 'Decrescente' },
  ];

  dayLabels: Record<string, string> = {
    mon: 'Seg',
    tue: 'Ter',
    wed: 'Qua',
    thu: 'Qui',
    fri: 'Sex',
    sat: 'Sáb',
    sun: 'Dom',
  };

  constructor(
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    private api: DbInspectorService,
    private auth: AuthService,
  ) {}

  ngOnInit(): void {
    this.load();
  }

  onSortByChange(value: string) {
    if (value === 'nextRun' || value === 'name' || value === 'status') {
      this.sortBy = value;
    }
  }

  onSortDirectionChange(value: string) {
    this.sortDirection = value === 'desc' ? 'desc' : 'asc';
  }

  get filtered(): EmailSchedule[] {
    const q = this.filter.trim().toLowerCase();
    const filtered = !q
      ? this.schedules
      : this.schedules.filter((s) => {
          return (
            s.to.toLowerCase().includes(q) ||
            s.cc.toLowerCase().includes(q) ||
            (s.subject || '').toLowerCase().includes(q) ||
            s.sql.toLowerCase().includes(q) ||
            (s.createdBy || '').toLowerCase().includes(q) ||
            s.time.toLowerCase().includes(q) ||
            this.formatDays(s.days).toLowerCase().includes(q)
          );
        });

    const dir = this.sortDirection === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (this.sortBy === 'name') {
        const left = String(a.subject || '').toLowerCase();
        const right = String(b.subject || '').toLowerCase();
        if (left < right) return -1 * dir;
        if (left > right) return 1 * dir;
        return 0;
      }
      if (this.sortBy === 'status') {
        const left = this.statusLabel(a).toUpperCase();
        const right = this.statusLabel(b).toUpperCase();
        if (left < right) return -1 * dir;
        if (left > right) return 1 * dir;
        return 0;
      }
      const left = this.nextRunTimestamp(a);
      const right = this.nextRunTimestamp(b);
      return (left - right) * dir;
    });
  }

  trackId = (_: number, s: EmailSchedule) => s.id;

  startNew() {
    this.dialog.open(EmailScheduleDialogComponent, {
      width: '1024px',
      maxWidth: '98vw',
      data: {
        sql: '',
        forceSchedule: true,
        save: (res: EmailScheduleResult) =>
          this.api.createEmailSchedule(buildSchedulePayload(res)).pipe(
            tap((schedule) => {
              this.schedules = [this.toUiSchedule(schedule), ...this.schedules];
              this.snack('Agendado com sucesso.');
            }),
          ),
      },
    });
  }

  sendSimpleTest() {
    const to = prompt('Para (e-mails separados por vírgula):');
    if (!to || !to.trim()) {
      this.snack('Informe pelo menos um e-mail.');
      return;
    }
    const cc = prompt('CC (opcional):') || '';

    this.api
      .sendEmailTest({
        to: to.trim(),
        cc: cc.trim(),
        subject: 'Teste de e-mail',
        message: 'Oi! Este é um e-mail de teste do AgroReport.',
      })
      .subscribe({
        next: () => this.snack('Teste enviado.'),
        error: () => this.snack('Falha ao enviar teste.'),
      });
  }

  edit(schedule: EmailSchedule) {
    this.closeMenu();
    this.dialog.open(EmailScheduleDialogComponent, {
      width: '1024px',
      maxWidth: '98vw',
      data: {
        ...schedule,
        forceSchedule: true,
        save: (res: EmailScheduleResult) =>
          this.api.updateEmailSchedule(schedule.id, buildSchedulePayload(res)).pipe(
            tap((updated) => {
              const mapped = this.toUiSchedule(updated);
              this.schedules = this.schedules.map((s) => (s.id === updated.id ? mapped : s));
              this.snack('Agendamento atualizado.');
            }),
          ),
      },
    });
  }

  toggleActive(schedule: EmailSchedule) {
    this.closeMenu();
    const request = schedule.active
      ? this.api.pauseEmailSchedule(schedule.id)
      : this.api.resumeEmailSchedule(schedule.id);

    request.subscribe({
      next: (updated) => {
        if (!updated) {
          this.load();
          this.snack('Status atualizado.');
          return;
        }
        const mapped = this.toUiSchedule(updated);
        this.schedules = this.schedules.map((s) => (s.id === updated.id ? mapped : s));
        this.snack(mapped.active ? 'Agendamento ativado.' : 'Agendamento pausado.');
      },
      error: () => this.snack('Falha ao atualizar status.'),
    });
  }

  /**
   * Dispara o proprio job do Quartz, e nao um envio remontado no frontend: assim a execucao
   * manual usa exatamente a configuracao gravada no agendamento.
   */
  sendNow(schedule: EmailSchedule) {
    if (this.sendingNowIds.has(schedule.id)) return;
    this.closeMenu();
    if (!confirm('Executar este agendamento agora?')) return;
    this.sendingNowIds.add(schedule.id);
    this.api.runEmailSchedule(schedule.id).subscribe({
      next: () => {
        this.sendingNowIds.delete(schedule.id);
        this.snack(
          schedule.sendOnlyIfDifferent
            ? 'Execução disparada. O e-mail sai somente se houver divergência.'
            : `Execução disparada para ${schedule.to}.`,
        );
      },
      error: () => {
        this.sendingNowIds.delete(schedule.id);
        this.snack('Falha ao executar agendamento.');
      },
    });
  }

  remove(schedule: EmailSchedule) {
    this.closeMenu();
    if (!confirm('Remover este agendamento?')) return;
    this.api.deleteEmailSchedule(schedule.id).subscribe({
      next: () => {
        this.schedules = this.schedules.filter((s) => s.id !== schedule.id);
        this.snack('Agendamento removido.');
      },
      error: () => this.snack('Falha ao remover agendamento.'),
    });
  }

  formatDays(days: string[]): string {
    const order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    return order
      .filter((d) => days.includes(d))
      .map((d) => this.dayLabels[d] || d)
      .join(', ');
  }

  formatDaysCompact(days: string[]): string {
    const order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    const normalized = (days || []).filter((d) => order.includes(d));
    if (!normalized.length) return '-';
    const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri'];
    const isWeekdays =
      weekdays.every((d) => normalized.includes(d)) && normalized.length === weekdays.length;
    if (isWeekdays) return 'Seg-Sex';
    const isEveryday =
      order.every((d) => normalized.includes(d)) && normalized.length === order.length;
    if (isEveryday) return 'Todos os dias';
    return this.formatDays(normalized);
  }

  scheduleWhen(s: EmailSchedule): string {
    if (s.frequency === 'DAILY') return `${s.time} • Diária`;
    if (s.frequency === 'MONTHLY') return `${s.time} • Todo dia ${s.monthDay ?? '-'}`;
    return `${s.time} • ${this.formatDaysCompact(s.days)}`;
  }

  /** O backend informa se o usuario pode ler o historico (dono ou admin). */
  canSeeHistory(s: EmailSchedule): boolean {
    return s.canReadExecutions === true;
  }

  get canWrite(): boolean {
    return this.auth.hasPermission('EMAIL_SCHEDULE_WRITE') || this.auth.isAdmin();
  }

  get canTest(): boolean {
    return this.auth.hasPermission('EMAIL_TEST') || this.auth.isAdmin();
  }

  toggleExecutions(s: EmailSchedule) {
    if (this.openExecutionsId === s.id) {
      this.openExecutionsId = null;
      return;
    }
    this.openExecutionsId = s.id;
    this.loadExecutions(s.id, 0);
  }

  loadExecutions(id: string, page: number) {
    this.executions = { ...this.executions, items: [], page, loading: true, error: '' };
    this.api.listEmailScheduleExecutions(id, page, this.executionsPageSize).subscribe({
      next: (res) => {
        if (this.openExecutionsId !== id) return;
        this.executions = {
          items: res.items || [],
          page: res.page ?? page,
          total: res.total ?? 0,
          loading: false,
          error: '',
        };
      },
      error: (err) => {
        if (this.openExecutionsId !== id) return;
        this.executions = {
          ...this.executions,
          loading: false,
          error: apiErrorMessage(err, 'Falha ao carregar o histórico.'),
        };
      },
    });
  }

  get executionsLastPage(): number {
    return Math.max(0, Math.ceil(this.executions.total / this.executionsPageSize) - 1);
  }

  executionStatusLabel(status: string): string {
    const labels: Record<string, string> = {
      SENT: 'Enviado',
      SKIPPED: 'Pulado',
      FAILED: 'Falhou',
      STARTED: 'Em andamento',
    };
    return labels[status] || status;
  }

  formatBytes(bytes: number | null): string {
    if (bytes == null) return '-';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  toggleMenu(id: string) {
    this.openMenuId = this.openMenuId === id ? null : id;
  }

  isMenuOpen(id: string): boolean {
    return this.openMenuId === id;
  }

  closeMenu() {
    this.openMenuId = null;
  }

  statusLabel(s: EmailSchedule): string {
    const raw = String(s.status || '').toUpperCase();
    if (raw.includes('RUNNING')) return 'Executando';
    if (raw === 'NONE') return 'Sem gatilho';
    if (!s.active) return 'Pausado';
    if (raw.includes('ERROR') || raw.includes('FAILED')) return 'Falhou';
    const nextRun = this.nextRunTimestamp(s);
    if (Number.isFinite(nextRun) && nextRun < Date.now() - 60_000) return 'Atrasado';
    return 'Ativo';
  }

  formatNextRunShort(value?: string): string {
    const parsedDate = this.parseScheduleDate(value);
    if (!parsedDate) return '-';
    const day = parsedDate.toLocaleDateString('pt-BR', { day: '2-digit' });
    const month = parsedDate
      .toLocaleDateString('pt-BR', { month: 'short' })
      .replace('.', '')
      .toLowerCase();
    const time = parsedDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return `${day} ${month} ${time}`;
  }

  nextRunTimezone(value?: string): string {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const zoneMatch = raw.match(/\[([^\]]+)\]\s*$/);
    return zoneMatch ? zoneMatch[1] : '';
  }

  isSendingNow(scheduleId: string): boolean {
    return this.sendingNowIds.has(scheduleId);
  }

  private nextRunTimestamp(s: EmailSchedule): number {
    const parsedDate = this.parseScheduleDate(s.nextRun);
    return parsedDate ? parsedDate.getTime() : Number.MAX_SAFE_INTEGER;
  }

  private load() {
    this.api.listEmailSchedules().subscribe({
      next: (schedules) => {
        this.schedules = (schedules || []).map((s) => this.toUiSchedule(s));
      },
      error: () => {
        this.schedules = [];
        this.snack('Falha ao carregar agendamentos.');
      },
    });
  }

  private toUiSchedule(api: ApiEmailSchedule | null | undefined): EmailSchedule {
    if (!api) {
      throw new Error('Agendamento invalido');
    }
    return {
      id: api.id,
      source: api.source === 'REPORT' ? 'REPORT' : 'SQL',
      frequency: api.frequency || 'WEEKLY',
      monthDay: api.monthDay ?? null,
      reportParams: api.reportParams || {},
      createdBy: api.createdBy || null,
      canReadExecutions: api.canReadExecutions === true,
      sql: api.sql || '',
      secondSql: api.secondSql || '',
      compareWithSap: api.compareWithSap || false,
      comparisonKey: api.comparisonKey || '',
      comparisonTolerances: api.comparisonTolerances || {},
      comparisonTolerancePercents: api.comparisonTolerancePercents || {},
      comparisonColumns: api.comparisonColumns || [],
      comparisonIgnoreColumns: api.comparisonIgnoreColumns || [],
      comparisonGroupBy: api.comparisonGroupBy || '',
      comparisonValueColumn: api.comparisonValueColumn || '',
      comparisonTopN: Number.isFinite(Number(api.comparisonTopN)) ? Number(api.comparisonTopN) : 10,
      sendOnlyIfDifferent: api.sendOnlyIfDifferent !== false,
      comparisonTitle: api.comparisonTitle || '',
      comparisonNote: api.comparisonNote || '',
      to: api.to,
      cc: api.cc || '',
      subject: api.subject || '',
      message: api.message || '',
      reportId: api.reportId || '',
      pdfMode: api.pdfMode,
      attachPdf: api.attachPdf || false,
      pdfTitle: api.pdfTitle || '',
      pdfSubtitle: api.pdfSubtitle || '',
      pdfIncludeSummary: api.pdfIncludeSummary !== false,
      pdfMaxRows: Number(api.pdfMaxRows) > 0 ? Number(api.pdfMaxRows) : 3000,
      attachXlsx: api.attachXlsx !== false,
      time: api.time,
      days: this.fromApiDays(api.days || []),
      active: this.isActive(api.status),
      status: api.status,
      nextRun: api.nextRun,
    };
  }

  private isActive(status?: string): boolean {
    const value = (status || '').toUpperCase();
    if (!value) return true;
    return value !== 'PAUSED' && value !== 'DISABLED' && value !== 'NONE';
  }

  private toApiDays(days: string[]): string[] {
    const map: Record<string, string> = {
      monday: 'mon',
      tuesday: 'tue',
      wednesday: 'wed',
      thursday: 'thu',
      friday: 'fri',
      saturday: 'sat',
      sunday: 'sun',
    };
    return days
      .map((d) => d.toLowerCase())
      .map((d) => map[d] || d)
      .filter(Boolean);
  }

  private fromApiDays(days: string[]): string[] {
    const map: Record<string, string> = {
      MONDAY: 'mon',
      TUESDAY: 'tue',
      WEDNESDAY: 'wed',
      THURSDAY: 'thu',
      FRIDAY: 'fri',
      SATURDAY: 'sat',
      SUNDAY: 'sun',
      monday: 'mon',
      tuesday: 'tue',
      wednesday: 'wed',
      thursday: 'thu',
      friday: 'fri',
      saturday: 'sat',
      sunday: 'sun',
    };
    return (days || []).map((d) => map[d] || d.toLowerCase());
  }

  private snack(msg: string) {
    this.snackBar.open(msg, 'OK', { duration: Math.max(1800, msg.length * 60) });
  }

  private parseScheduleDate(value?: string): Date | null {
    const raw = String(value || '').trim();
    if (!raw) return null;
    const noZoneName = raw.replace(/\[[^\]]+\]\s*$/, '');
    const parsed = Date.parse(noZoneName);
    if (Number.isNaN(parsed)) return null;
    return new Date(parsed);
  }
}
