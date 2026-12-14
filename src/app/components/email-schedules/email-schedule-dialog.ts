import { Component, DoCheck, Inject, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Observable, Subject, Subscription, takeUntil } from 'rxjs';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import {
  ComparisonPreviewResponse,
  DbInspectorService,
  EmailSendPayload,
  ReportParamValue,
  ScheduleFrequency,
  ScheduleSource,
} from '../../services/db-inspector.service';
import { AuthService } from '../../services/auth.service';
import {
  ReportService,
  ReportDefinition,
  ReportVariable,
  ReportVariableOption,
} from '../../services/report.service';
import {
  MultiSelectOption,
  ReportsMultiSelectComponent,
} from '../reports/controls/multi-select/reports-multi-select.component';

import { buildParamsForOptions, parseVariableValue } from '../reports/core/reports.component.utils';

export interface EmailScheduleData {
  /** Chamada de gravacao: o dialog so fecha quando ela conclui com sucesso. */
  save?: (result: EmailScheduleResult) => Observable<unknown>;
  source?: ScheduleSource;
  frequency?: ScheduleFrequency;
  monthDay?: number | null;
  reportParams?: Record<string, ReportParamValue>;
  sql: string;
  forceSchedule?: boolean;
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
  to?: string;
  cc?: string;
  subject?: string;
  message?: string;
  reportId?: string;
  attachPdf?: boolean;
  pdfMode?: 'report' | 'scheduled_sql';
  pdfTitle?: string;
  pdfSubtitle?: string;
  pdfIncludeSummary?: boolean;
  pdfMaxRows?: number;
  attachXlsx?: boolean;
  time?: string;
  days?: string[];
}

export interface EmailScheduleResult {
  source: ScheduleSource;
  frequency: ScheduleFrequency;
  monthDay: number;
  reportParams: Record<string, ReportParamValue>;
  sql: string;
  secondSql: string;
  compareWithSap: boolean;
  comparisonKey: string;
  comparisonTolerances: Record<string, number>;
  comparisonTolerancePercents: Record<string, number>;
  comparisonColumns: string[];
  comparisonIgnoreColumns: string[];
  comparisonGroupBy: string;
  comparisonValueColumn: string;
  comparisonTopN: number;
  sendOnlyIfDifferent: boolean;
  comparisonTitle: string;
  comparisonNote: string;
  to: string;
  cc: string;
  subject: string;
  message: string;
  reportId: string;
  attachPdf: boolean;
  pdfTitle: string;
  pdfSubtitle: string;
  pdfIncludeSummary: boolean;
  pdfMaxRows: number;
  attachXlsx: boolean;
  time: string;
  days: string[];
}

type ToleranceEntry = {
  field: string;
  value: string;
};

/**
 * Campos de comparacao no formato da API. Compartilhado pelos tres pontos que abrem o dialog
 * (query runner, novo agendamento e edicao) para nao repetir o mapeamento.
 */
export function buildComparisonPayload(result: EmailScheduleResult) {
  return {
    secondSql: result.secondSql || undefined,
    compareWithSap: result.compareWithSap,
    comparisonKey: result.comparisonKey || undefined,
    comparisonTolerances: Object.keys(result.comparisonTolerances || {}).length
      ? result.comparisonTolerances
      : undefined,
    comparisonTolerancePercents: Object.keys(result.comparisonTolerancePercents || {}).length
      ? result.comparisonTolerancePercents
      : undefined,
    comparisonColumns: result.comparisonColumns?.length ? result.comparisonColumns : undefined,
    comparisonIgnoreColumns: result.comparisonIgnoreColumns?.length
      ? result.comparisonIgnoreColumns
      : undefined,
    comparisonGroupBy: result.comparisonGroupBy || undefined,
    comparisonValueColumn: result.comparisonValueColumn || undefined,
    comparisonTopN: result.comparisonTopN,
    sendOnlyIfDifferent: result.sendOnlyIfDifferent,
    comparisonTitle: result.comparisonTitle || undefined,
    comparisonNote: result.comparisonNote || undefined,
  };
}

/**
 * Corpo de criacao/edicao de agendamento no formato da API. Compartilhado pelos tres pontos que
 * abrem o dialog. Campos exclusivos de SQL (comparacao, opcoes de PDF) so saem com source SQL;
 * attachPdf e attachXlsx sempre vao explicitos porque o backend assume attachXlsx=true se omitido.
 */
/** Valor digitado -> string canonica aceita pela API (BigDecimal, LocalDate, LocalDateTime ISO). */
export function canonicalManualValue(
  type: ReportVariable['type'],
  raw: string,
  label: string,
): { value?: string; error?: string } {
  const text = raw.trim();
  const invalid = (what: string) => ({ error: `Valor inválido para ${label}: ${what}.` });
  if (type === 'number') {
    if (!/^[+-]?\d+(\.\d+)?$/.test(text))
      return invalid('esperado número decimal (ex.: 12 ou -3.5)');
    return { value: text.replace(/^\+/, '') };
  }
  if (type === 'date' || type === 'datetime') {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
    const [y, mo, d, h = '00', mi = '00', sec = '00'] = (m?.slice(1) ?? []) as string[];
    const day = new Date(Date.UTC(+y, +mo - 1, +d));
    const real =
      !!m &&
      day.getUTCFullYear() === +y &&
      day.getUTCMonth() === +mo - 1 &&
      day.getUTCDate() === +d &&
      +h < 24 &&
      +mi < 60 &&
      +sec < 60;
    if (type === 'date') {
      return real && m![4] === undefined
        ? { value: `${y}-${mo}-${d}` }
        : invalid('esperado yyyy-MM-dd');
    }
    return real && m![4] !== undefined
      ? { value: `${y}-${mo}-${d}T${h}:${mi}:${sec}` }
      : invalid('esperado yyyy-MM-ddTHH:mm[:ss]');
  }
  const parsed = parseVariableValue(type, text, '', false, label);
  return parsed.error ? { error: parsed.error } : { value: text };
}

export function buildSchedulePayload(result: EmailScheduleResult): EmailSendPayload {
  const isSql = result.source === 'SQL';
  const scheduled = Boolean(result.time);
  return {
    source: result.source,
    ...(isSql
      ? {
          sql: result.sql,
          ...buildComparisonPayload(result),
          pdfTitle: result.attachPdf ? result.pdfTitle || undefined : undefined,
          pdfSubtitle: result.attachPdf ? result.pdfSubtitle || undefined : undefined,
          pdfIncludeSummary: result.attachPdf ? result.pdfIncludeSummary : undefined,
          pdfMaxRows: result.attachPdf ? result.pdfMaxRows : undefined,
        }
      : { reportId: result.reportId, reportParams: result.reportParams }),
    to: result.to,
    cc: result.cc,
    subject: result.subject,
    message: result.message || undefined,
    attachPdf: result.attachPdf,
    // O backend recusa SQL + pdfMode 'report'; nesse modo o PDF e gerado a partir do SQL.
    pdfMode: isSql && result.attachPdf ? 'scheduled_sql' : undefined,
    attachXlsx: result.attachXlsx,
    frequency: scheduled ? result.frequency : undefined,
    time: result.time || undefined,
    days: scheduled && result.frequency === 'WEEKLY' ? result.days : undefined,
    monthDay: scheduled && result.frequency === 'MONTHLY' ? result.monthDay : undefined,
    asDict: true,
    withDescription: true,
  };
}

/** Mensagem do backend (`{message}`) ou a padrao, para o usuario ver o motivo de um 400. */
export function apiErrorMessage(err: unknown, fallback: string): string {
  const message = (err as { error?: { message?: unknown } })?.error?.message;
  return typeof message === 'string' && message.trim() ? message : fallback;
}

export const RELATIVE_DATE_TOKENS = [
  { value: '@hoje', label: 'Hoje' },
  { value: '@ontem', label: 'Ontem' },
  { value: '@inicio_mes', label: 'Início do mês' },
  { value: '@fim_mes', label: 'Fim do mês' },
  { value: '@inicio_mes_anterior', label: 'Início do mês anterior' },
  { value: '@fim_mes_anterior', label: 'Fim do mês anterior' },
  { value: '@inicio_semana_anterior', label: 'Início da semana anterior (seg)' },
  { value: '@fim_semana_anterior', label: 'Fim da semana anterior (dom)' },
];

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Token relativo (@hoje...) -> data ISO local; null se nao for um token conhecido. */
export function resolveRelativeDate(token: string, now = new Date()): string | null {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  const monday = d - ((now.getDay() + 6) % 7);
  switch (token) {
    case '@hoje':
      return iso(now);
    case '@ontem':
      return iso(new Date(y, m, d - 1));
    case '@inicio_mes':
      return iso(new Date(y, m, 1));
    case '@fim_mes':
      return iso(new Date(y, m + 1, 0));
    case '@inicio_mes_anterior':
      return iso(new Date(y, m - 1, 1));
    case '@fim_mes_anterior':
      return iso(new Date(y, m, 0));
    case '@inicio_semana_anterior':
      return iso(new Date(y, m, monday - 7));
    case '@fim_semana_anterior':
      return iso(new Date(y, m, monday - 1));
    default:
      return null;
  }
}

const GRUPO_EMAIL =
  /^[a-z0-9_%+-]+(\.[a-z0-9_%+-]+)*@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)*gruporovema\.com\.br$/;

/** Endereco simples e estrito no dominio gruporovema.com.br (ou subdominio), em minusculas. */
export function isGrupoEmail(value: string): boolean {
  return GRUPO_EMAIL.test(value);
}

const DAYS = [
  { id: 'mon', label: 'Seg' },
  { id: 'tue', label: 'Ter' },
  { id: 'wed', label: 'Qua' },
  { id: 'thu', label: 'Qui' },
  { id: 'fri', label: 'Sex' },
  { id: 'sat', label: 'Sáb' },
  { id: 'sun', label: 'Dom' },
];

@Component({
  selector: 'app-email-schedule-dialog',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatDialogModule,
    MatSnackBarModule,
    ReportsMultiSelectComponent,
  ],
  templateUrl: './email-schedule-dialog.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./email-schedule-dialog.css'],
})
export class EmailScheduleDialogComponent implements DoCheck, OnDestroy {
  sql = '';
  secondSql = '';
  compareWithSap = false;
  comparisonKey = '';
  comparisonColumnsText = '';
  comparisonIgnoreColumnsText = '';
  comparisonGroupBy = '';
  comparisonValueColumn = '';
  comparisonTopN = 10;
  sendOnlyIfDifferent = true;
  comparisonTitle = '';
  comparisonNote = '';
  source: ScheduleSource = 'SQL';
  frequency: ScheduleFrequency = 'WEEKLY';
  monthDay = 1;
  reportParams: Record<string, string> = {};
  multiParams: Record<string, string[]> = {};
  multiDraft: Record<string, string> = {};
  multiDraftChoice: Record<string, string> = {};
  attachPdf = false;
  pdfTitle = '';
  pdfSubtitle = '';
  pdfIncludeSummary = true;
  pdfMaxRows = 3000;
  attachXlsx = true;
  reportId = '';
  message = '';
  scheduleEnabled = true;
  toInput = '';
  ccInput = '';
  toChips: string[] = [];
  ccChips: string[] = [];
  subject = '';
  time = '08:00';
  days: Set<string> = new Set(['mon', 'tue', 'wed', 'thu', 'fri']);
  sqlExpanded = false;
  messageExpanded = false;
  secondSqlExpanded = false;

  readonly daysOptions = DAYS;
  readonly relativeDateTokens = RELATIVE_DATE_TOKENS;
  readonly dateChoiceOptions: MultiSelectOption[] = [
    ...RELATIVE_DATE_TOKENS.map((t) => ({ value: t.value, label: t.label })),
    { value: 'fixed', label: 'Data específica…' },
  ];
  /** Variaveis de data (unicas) em que o usuario escolheu "Data especifica" e ainda nao digitou a data. */
  dateFixed: Record<string, boolean> = {};
  readonly booleanOptions: MultiSelectOption[] = [
    { value: 'true', label: 'Sim' },
    { value: 'false', label: 'Não' },
  ];
  /** Listas de opcoes das variaveis com optionsSql, como na tela de execucao. */
  optionsByKey: Record<string, MultiSelectOption[]> = {};
  optionsLoading: Record<string, boolean> = {};
  optionsError: Record<string, boolean> = {};
  /** Lista cortada no limite: valores alem dele so entram por digitacao. */
  optionsTruncated: Record<string, boolean> = {};
  manualDraft: Record<string, string> = {};
  readonly optionsLimit = 100;
  private readonly destroy$ = new Subject<void>();
  private destroyed = false;
  manualError: Record<string, string> = {};
  private optionsSubs = new Map<string, Subscription>();
  private reloadTimer: ReturnType<typeof setTimeout> | null = null;
  private optionsSignature: Record<string, string> = {};
  private paramsSnapshot = '';
  readonly monthDays = Array.from({ length: 28 }, (_, i) => i + 1);
  readonly serverTimezone = 'America/Porto_Velho';
  readonly messageVariables = [
    '{{status}}',
    '{{apenas_agromobi}}',
    '{{apenas_sap}}',
    '{{linhas_diferentes}}',
    '{{linhas_correspondentes}}',
    '{{valor_divergente}}',
    '{{grupo_top}}',
    '{{data_execucao}}',
    '{{schedule_id}}',
  ];
  sendingTest = false;
  recipientError = '';
  ccError = '';
  readonly maxRecipients = 30;
  readonly isEditMode: boolean;
  readonly showSourceSwitch: boolean;
  readonly canRunReports: boolean;
  readonly canSchedule: boolean;
  readonly canTest: boolean;
  legacyPdf = false;
  legacyChoice: 'convert' | 'keepSql' | null = null;
  saving = false;
  saveError = '';
  private reportsRequested = false;
  private readonly saveFn?: (result: EmailScheduleResult) => Observable<unknown>;
  reportsLoading = false;
  readonly forceScheduleMode: boolean;
  readonly reports: ReportDefinition[] = [];
  tolerances: ToleranceEntry[] = [];
  tolerancePercents: ToleranceEntry[] = [];
  compareError = '';
  pdfError = '';
  toleranceError = '';
  previewing = false;
  previewResult: ComparisonPreviewResponse | null = null;
  previewError = '';

  constructor(
    @Inject(MAT_DIALOG_DATA) data: EmailScheduleData,
    private dialogRef: MatDialogRef<EmailScheduleDialogComponent, EmailScheduleResult>,
    private snackBar: MatSnackBar,
    private api: DbInspectorService,
    private reportService: ReportService,
    auth: AuthService,
  ) {
    this.forceScheduleMode = Boolean(data?.forceSchedule);
    this.showSourceSwitch = this.forceScheduleMode;
    this.saveFn = data?.save;
    this.canRunReports =
      (auth.hasPermission('REPORT_RUN') && auth.hasPermission('REPORT_READ')) || auth.isAdmin();
    this.canTest = auth.hasPermission('EMAIL_TEST') || auth.isAdmin();
    this.canSchedule = auth.hasPermission('EMAIL_SCHEDULE_WRITE') || auth.isAdmin();
    this.source = data?.source === 'REPORT' ? 'REPORT' : 'SQL';
    this.legacyPdf =
      this.source === 'SQL' &&
      Boolean(data?.attachPdf) &&
      data?.pdfMode === 'report' &&
      !!data?.reportId;
    this.showSourceSwitch = this.showSourceSwitch && !this.legacyPdf;
    this.frequency = data?.frequency || 'WEEKLY';
    this.monthDay = Number(data?.monthDay) > 0 ? Number(data?.monthDay) : 1;
    for (const [key, value] of Object.entries(data?.reportParams || {})) {
      if (Array.isArray(value)) this.multiParams[key] = value.map(String);
      else this.reportParams[key] = String(value);
    }
    this.isEditMode = Boolean(data?.subject || data?.to || data?.cc || data?.days?.length);
    this.sql = (data?.sql || '').trim();
    this.secondSql = (data?.secondSql || '').trim();
    this.compareWithSap = Boolean(data?.compareWithSap);
    this.comparisonKey = data?.comparisonKey || '';
    this.comparisonColumnsText = (data?.comparisonColumns || []).join(', ');
    this.comparisonIgnoreColumnsText = (data?.comparisonIgnoreColumns || []).join(', ');
    this.comparisonGroupBy = data?.comparisonGroupBy || '';
    this.comparisonValueColumn = data?.comparisonValueColumn || '';
    this.comparisonTopN = Number.isFinite(Number(data?.comparisonTopN))
      ? Number(data?.comparisonTopN)
      : 10;
    this.sendOnlyIfDifferent = data?.sendOnlyIfDifferent !== false;
    this.comparisonTitle = data?.comparisonTitle || '';
    this.comparisonNote = data?.comparisonNote || '';
    this.attachPdf = Boolean(data?.attachPdf);
    this.pdfTitle = data?.pdfTitle || '';
    this.pdfSubtitle = data?.pdfSubtitle || '';
    this.pdfIncludeSummary = data?.pdfIncludeSummary !== false;
    this.pdfMaxRows = Number(data?.pdfMaxRows) > 0 ? Number(data?.pdfMaxRows) : 3000;
    this.attachXlsx = data?.attachXlsx !== false;
    this.reportId = data?.reportId || '';
    this.message = data?.message || '';
    this.toChips = this.parseEmails(data?.to || '');
    this.ccChips = this.parseEmails(data?.cc || '');
    this.subject = data?.subject || '';
    this.time = data?.time || '08:00';
    if (data?.days?.length) {
      this.days = new Set(data.days);
      this.scheduleEnabled = true;
    } else if (this.forceScheduleMode) {
      this.scheduleEnabled = true;
    } else {
      this.scheduleEnabled = false;
    }
    // O envio recorrente por /email/send exige EMAIL_SCHEDULE_WRITE; sem ela so o envio imediato.
    if (!this.forceScheduleMode && !this.canSchedule) this.scheduleEnabled = false;
    this.tolerances = this.normalizeToleranceEntries(data?.comparisonTolerances);
    this.tolerancePercents = this.normalizeToleranceEntries(data?.comparisonTolerancePercents);
    if (this.source === 'REPORT') this.loadReports();
  }

  toggleDay(dayId: string) {
    if (this.days.has(dayId)) {
      this.days.delete(dayId);
    } else {
      this.days.add(dayId);
    }
  }

  get canSave(): boolean {
    this.validateAdvancedFields();
    const hasSchedule = this.forceScheduleMode || this.scheduleEnabled;
    const hasSource =
      this.source === 'SQL'
        ? Boolean(this.sql.trim())
        : Boolean(this.reportId) && this.missingRequiredParams.length === 0;
    return Boolean(
      hasSource &&
      this.toChips.length &&
      this.subject.trim() &&
      (!this.legacyPdf || this.legacyChoice !== null) &&
      (!hasSchedule || (this.time && (this.frequency !== 'WEEKLY' || this.days.size))) &&
      !this.recipientError &&
      !this.ccError &&
      !this.compareError &&
      !this.pdfError &&
      !this.toleranceError,
    );
  }

  get canSendTest(): boolean {
    return this.toChips.length > 0 && !this.recipientError;
  }

  get modalTitle(): string {
    return this.isEditMode ? 'Editar agendamento' : 'Criar agendamento';
  }

  get selectedReport(): ReportDefinition | undefined {
    return this.reports.find((report) => report.id === this.reportId);
  }

  get reportVariables(): ReportVariable[] {
    return [...(this.selectedReport?.variables || [])].sort((a, b) => a.orderIndex - b.orderIndex);
  }

  get missingRequiredParams(): ReportVariable[] {
    return this.reportVariables.filter(
      (variable) =>
        variable.required &&
        (variable.multiple
          ? !(this.multiParams[variable.key] || []).length
          : !(this.reportParams[variable.key] || '').trim()),
    );
  }

  get selectedReportName(): string {
    if (!this.reportId) return 'Selecione um relatório';
    const selected = this.reports.find((report) => report.id === this.reportId);
    return selected?.name || this.reportId;
  }

  get reportOptions(): MultiSelectOption[] {
    return this.reports.map((report) => ({ value: report.id, label: report.name }));
  }

  get sqlSnippet(): string {
    const lines = this.sql
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (!lines.length) return 'Sem SQL definido.';
    const first = lines[0];
    return first.length > 140 ? `${first.slice(0, 140)}...` : first;
  }

  get currentDayPreset(): 'workdays' | 'everyday' | 'weekend' | 'custom' {
    const has = (d: string) => this.days.has(d);
    const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri'];
    const all = [...weekdays, 'sat', 'sun'];
    const weekend = ['sat', 'sun'];
    if (weekdays.every(has) && this.days.size === weekdays.length) return 'workdays';
    if (all.every(has) && this.days.size === all.length) return 'everyday';
    if (weekend.every(has) && this.days.size === weekend.length) return 'weekend';
    return 'custom';
  }

  cancel() {
    if (this.saving) return;
    this.dialogRef.close();
  }

  sendTest() {
    this.flushPendingInputs();
    if (!this.canSendTest) {
      this.snackBar.open('Informe ao menos um destinatário para enviar o teste.', 'OK', {
        duration: 1800,
      });
      return;
    }

    this.sendingTest = true;
    this.api
      .sendEmailTest({
        to: this.toChips.join(','),
        cc: this.ccChips.join(','),
        subject: this.subject.trim() || 'Teste de agendamento',
        message: 'Este é um e-mail de teste do agendamento de SQL.',
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.snackBar.open(`Teste enviado para ${this.toChips.length} destinatário(s).`, 'OK', {
            duration: 2000,
          });
        },
        error: () => {
          this.snackBar.open('Falha ao enviar teste.', 'OK', { duration: 2000 });
        },
      })
      .add(() => (this.sendingTest = false));
  }

  save() {
    this.flushPendingInputs();
    if (this.source === 'REPORT' && !this.flushManualDrafts()) return;
    this.validateAdvancedFields();
    if (!this.canSave) return;
    const payload: EmailScheduleResult = {
      source: this.source,
      frequency: this.frequency,
      monthDay: Number(this.monthDay) || 1,
      reportParams: this.source === 'REPORT' ? this.cleanReportParams() : {},
      sql: this.source === 'SQL' ? this.sql.trim() : '',
      secondSql: this.secondSql.trim(),
      compareWithSap: this.source === 'SQL' && this.compareWithSap,
      comparisonKey: this.comparisonKey.trim(),
      comparisonTolerances: this.toToleranceRecord(this.tolerances),
      comparisonTolerancePercents: this.toToleranceRecord(this.tolerancePercents),
      comparisonColumns: this.parseColumnList(this.comparisonColumnsText),
      comparisonIgnoreColumns: this.parseColumnList(this.comparisonIgnoreColumnsText),
      comparisonGroupBy: this.comparisonGroupBy.trim(),
      comparisonValueColumn: this.comparisonValueColumn.trim(),
      comparisonTopN: Math.max(0, Number(this.comparisonTopN) || 0),
      sendOnlyIfDifferent: this.sendOnlyIfDifferent,
      comparisonTitle: this.comparisonTitle.trim(),
      comparisonNote: this.comparisonNote.trim(),
      to: this.toChips.join(','),
      cc: this.ccChips.join(','),
      subject: this.subject.trim(),
      message: this.message.trim(),
      reportId: this.source === 'REPORT' ? this.reportId : '',
      attachPdf: this.attachPdf,
      pdfTitle: this.pdfTitle.trim(),
      pdfSubtitle: this.pdfSubtitle.trim(),
      pdfIncludeSummary: this.pdfIncludeSummary,
      pdfMaxRows: Number(this.pdfMaxRows) || 0,
      attachXlsx: this.attachXlsx,
      time: this.forceScheduleMode || this.scheduleEnabled ? this.time : '',
      days: this.forceScheduleMode || this.scheduleEnabled ? Array.from(this.days) : [],
    };
    if (!this.saveFn) {
      this.dialogRef.close(payload);
      return;
    }
    if (this.saving) return;
    this.saving = true;
    this.dialogRef.disableClose = true;
    this.saveError = '';
    this.saveFn(payload)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.saving = false;
          this.dialogRef.close(payload);
        },
        error: (err) => {
          this.saving = false;
          this.dialogRef.disableClose = false;
          this.saveError = apiErrorMessage(err, 'Não foi possível salvar. Tente novamente.');
        },
      });
  }

  toggleCompareWithSap() {
    this.compareWithSap = !this.compareWithSap;
    this.validateAdvancedFields();
  }

  /** Agendamento antigo (SQL + PDF de relatorio): o usuario decide explicitamente como segue. */
  chooseLegacy(choice: 'convert' | 'keepSql') {
    if (choice === 'convert' && !this.canRunReports) return;
    this.legacyChoice = choice;
    this.setSource(choice === 'convert' ? 'REPORT' : 'SQL');
  }

  setSource(source: ScheduleSource) {
    this.source = source;
    if (source === 'REPORT') this.loadReports();
    this.validateAdvancedFields();
  }

  onReportChange(id: string) {
    this.reportId = id;
    this.reportParams = {};
    this.multiParams = {};
    this.optionsByKey = {};
    this.optionsLoading = {};
    this.optionsError = {};
    this.optionsTruncated = {};
    this.manualDraft = {};
    this.manualError = {};
    this.cancelOptionRequests();
    this.optionsSignature = {};
    this.dateFixed = {};
    for (const variable of this.reportVariables) {
      if (variable.defaultValue == null) continue;
      if (variable.multiple) this.multiParams[variable.key] = [variable.defaultValue];
      else this.reportParams[variable.key] = variable.defaultValue;
    }
    this.reloadOptions();
  }

  hasOptions(variable: ReportVariable): boolean {
    return !!variable.optionsSql?.trim();
  }

  /** Valores atuais; multiplos como array para preservar virgulas dentro de um valor. Datas relativas viram ISO so aqui. */
  private optionInputs(): Record<string, string | string[]> {
    const inputs: Record<string, string | string[]> = {};
    for (const v of this.reportVariables) {
      const items = v.multiple ? this.multiParams[v.key] || [] : [this.reportParams[v.key] || ''];
      inputs[v.key] = items.map((item) =>
        v.type === 'date' ? (resolveRelativeDate(item) ?? item) : item,
      );
    }
    return inputs;
  }

  /** Recarrega as listas cujos parametros (os das outras variaveis) mudaram; cada campo cancela a requisicao anterior. */
  reloadOptions() {
    const reportId = this.reportId;
    if (!reportId || this.destroyed) return;
    const inputs = this.optionInputs();
    for (const variable of this.reportVariables) {
      const key = variable.key;
      if (!this.hasOptions(variable)) continue;
      const params = buildParamsForOptions(this.reportVariables, inputs, key);
      const signature = JSON.stringify(params);
      if (this.optionsSignature[key] === signature) continue;
      this.optionsSubs.get(key)?.unsubscribe();
      this.optionsSignature[key] = signature;
      this.optionsLoading[key] = true;
      this.optionsError[key] = false;
      this.optionsSubs.set(
        key,
        this.reportService.listVariableOptions(reportId, key, params, this.optionsLimit).subscribe({
          next: (opts) => {
            this.optionsByKey[key] = this.withSavedValues(
              variable,
              opts.map((o) => ({ value: String(o.valor ?? ''), label: String(o.descricao ?? '') })),
            );
            this.setTruncated(key, opts.length >= this.optionsLimit);
            this.optionsLoading[key] = false;
          },
          error: () => {
            // Sem assinatura, a proxima mudanca (ou "Tentar novamente") busca de novo.
            delete this.optionsSignature[key];
            this.optionsByKey[key] = this.withSavedValues(variable, []);
            this.optionsError[key] = true;
            this.optionsLoading[key] = false;
          },
        }),
      );
    }
  }

  /** Sincrono: assim que os parametros de uma lista mudam, a lista antiga deixa de ser oferecida. */
  private invalidateStaleOptions() {
    if (!this.reportId) return;
    const inputs = this.optionInputs();
    for (const variable of this.reportVariables) {
      const key = variable.key;
      if (!this.hasOptions(variable)) continue;
      const signature = JSON.stringify(buildParamsForOptions(this.reportVariables, inputs, key));
      if (this.optionsSignature[key] === signature) continue;
      this.optionsSubs.get(key)?.unsubscribe();
      delete this.optionsSignature[key];
      this.optionsError[key] = false;
      this.optionsLoading[key] = true;
      this.optionsByKey[key] = this.withSavedValues(variable, []);
    }
  }

  /** Sem a lista cortada nao ha entrada manual: rascunho e erro pendentes sao descartados. */
  private setTruncated(key: string, truncated: boolean) {
    this.optionsTruncated[key] = truncated;
    if (truncated) return;
    this.manualDraft[key] = '';
    this.manualError[key] = '';
  }

  retryOptions(key: string) {
    delete this.optionsSignature[key];
    this.reloadOptions();
  }

  /** Valor fora da lista cortada: entra como selecionado (rotulo = valor). */
  addManualValue(variable: ReportVariable): boolean {
    const key = variable.key;
    const raw = (this.manualDraft[key] || '').trim();
    if (!raw) return true;
    const checked = canonicalManualValue(variable.type, raw, variable.label || key);
    if (checked.error) {
      this.manualError[key] = checked.error;
      return false;
    }
    const value = checked.value!;
    this.manualError[key] = '';
    if (variable.multiple) {
      const list = (this.multiParams[key] ||= []);
      if (!list.includes(value)) list.push(value);
    } else {
      this.reportParams[key] = value;
    }
    this.manualDraft[key] = '';
    this.optionsByKey[key] = this.withSavedValues(variable, this.optionsByKey[key] || []);
    return true;
  }

  /** Rascunhos manuais pendentes entram no salvar; um invalido bloqueia (erro no campo). */
  private flushManualDrafts(): boolean {
    let ok = true;
    for (const variable of this.reportVariables) {
      if (!this.optionsTruncated[variable.key]) continue;
      if (!this.addManualValue(variable)) ok = false;
    }
    return ok;
  }

  ngDoCheck() {
    const snapshot = JSON.stringify([this.reportParams, this.multiParams]);
    if (snapshot === this.paramsSnapshot) return;
    this.paramsSnapshot = snapshot;
    this.invalidateStaleOptions();
    // Debounce: digitacao em campos de texto nao dispara uma requisicao por tecla.
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = null;
      this.reloadOptions();
    }, 300);
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.destroy$.next();
    this.destroy$.complete();
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    this.cancelOptionRequests();
  }

  private cancelOptionRequests() {
    this.optionsSubs.forEach((sub) => sub.unsubscribe());
    this.optionsSubs.clear();
  }

  /** Valores salvos fora da lista continuam visiveis (rotulo = valor) e nao se perdem ao editar. */
  private withSavedValues(variable: ReportVariable, options: MultiSelectOption[]) {
    const saved = variable.multiple
      ? this.multiParams[variable.key] || []
      : [this.reportParams[variable.key] || ''];
    const known = new Set(options.map((o) => o.value));
    const extra = saved.filter((v) => v && !known.has(v)).map((v) => ({ value: v, label: v }));
    return [...extra, ...options];
  }

  onMultiDateChoice(variable: ReportVariable, choice: string) {
    this.multiDraftChoice[variable.key] = choice;
    if (choice === 'fixed') return;
    this.addMultiItem(variable);
    this.multiDraftChoice[variable.key] = '';
  }

  onMultiDateValue(variable: ReportVariable, value: string) {
    this.multiDraft[variable.key] = value;
    this.addMultiItem(variable);
    this.multiDraftChoice[variable.key] = '';
  }

  /** Para variaveis de data: 'fixed' ou o token relativo escolhido. */
  dateChoice(key: string): string {
    const value = this.reportParams[key] || '';
    if (value.startsWith('@')) return value;
    return value || this.dateFixed[key] ? 'fixed' : '';
  }

  setDateChoice(key: string, choice: string) {
    this.dateFixed[key] = choice === 'fixed';
    if (choice !== 'fixed' || (this.reportParams[key] || '').startsWith('@')) {
      this.reportParams[key] = choice === 'fixed' ? '' : choice;
    }
  }

  inputTypeFor(variable: ReportVariable): string {
    if (variable.type === 'number') return 'number';
    if (variable.type === 'datetime') return 'datetime-local';
    return 'text';
  }

  draftChoice(key: string): string {
    return this.multiDraftChoice[key] || '';
  }

  /** Valores de variaveis multiplas sao itens separados: virgulas dentro de um valor sao preservadas. */
  addMultiItem(variable: ReportVariable) {
    const key = variable.key;
    const choice = this.draftChoice(key);
    const value =
      variable.type === 'date' && choice && choice !== 'fixed'
        ? choice
        : (this.multiDraft[key] || '').trim();
    if (!value) return;
    const list = (this.multiParams[key] ||= []);
    if (!list.includes(value)) list.push(value);
    this.multiDraft[key] = '';
  }

  removeMultiItem(key: string, index: number) {
    this.multiParams[key]?.splice(index, 1);
  }

  paramItemLabel(item: string): string {
    return this.relativeDateTokens.find((t) => t.value === item)?.label || item;
  }

  /** Strings salvas antes de existir lista (legado) viram um unico item nas variaveis multiplas. */
  private normalizeLoadedParams() {
    for (const variable of this.reportVariables) {
      const legacy = (this.reportParams[variable.key] || '').trim();
      if (variable.multiple && legacy && !this.multiParams[variable.key]) {
        this.multiParams[variable.key] = [legacy];
      }
      if (variable.multiple) delete this.reportParams[variable.key];
    }
  }

  private cleanReportParams(): Record<string, ReportParamValue> {
    // Sem o relatorio carregado (ex.: nao e mais agendavel) preserva o que ja estava gravado.
    const keys = this.selectedReport
      ? this.reportVariables.map((variable) => variable.key)
      : [...Object.keys(this.reportParams), ...Object.keys(this.multiParams)];
    const out: Record<string, ReportParamValue> = {};
    for (const key of keys) {
      const items = this.multiParams[key];
      if (items?.length) {
        out[key] = [...items];
        continue;
      }
      const value = (this.reportParams[key] || '').trim();
      if (value) out[key] = value;
    }
    return out;
  }

  addTolerance() {
    this.tolerances.push({ field: '', value: '' });
  }

  removeTolerance(index: number) {
    this.tolerances.splice(index, 1);
    this.validateAdvancedFields();
  }

  addTolerancePercent() {
    this.tolerancePercents.push({ field: '', value: '' });
  }

  removeTolerancePercent(index: number) {
    this.tolerancePercents.splice(index, 1);
    this.validateAdvancedFields();
  }

  onToleranceChange() {
    this.validateAdvancedFields();
  }

  previewComparison() {
    this.flushPendingInputs();
    this.validateAdvancedFields();
    this.previewError = '';
    this.previewResult = null;
    if (!this.sql.trim() || !this.secondSql.trim()) {
      this.previewError = 'Informe a consulta principal e o SQL SAP para testar.';
      return;
    }
    if (this.compareError || this.toleranceError) return;

    this.previewing = true;
    this.api
      .previewEmailComparison({
        sql: this.sql.trim(),
        secondSql: this.secondSql.trim(),
        comparisonKey: this.comparisonKey.trim() || undefined,
        comparisonTolerances: this.toToleranceRecord(this.tolerances),
        comparisonTolerancePercents: this.toToleranceRecord(this.tolerancePercents),
        comparisonColumns: this.parseColumnList(this.comparisonColumnsText),
        comparisonIgnoreColumns: this.parseColumnList(this.comparisonIgnoreColumnsText),
        comparisonGroupBy: this.comparisonGroupBy.trim() || undefined,
        comparisonValueColumn: this.comparisonValueColumn.trim() || undefined,
        sampleLimit: 20,
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (result) => {
          this.previewResult = result;
        },
        error: (err) => {
          this.previewError = err?.error?.message || 'Falha ao testar a comparação.';
        },
      })
      .add(() => (this.previewing = false));
  }

  toggleSqlExpanded() {
    this.sqlExpanded = !this.sqlExpanded;
  }

  toggleMessageExpanded() {
    this.messageExpanded = !this.messageExpanded;
  }

  toggleSecondSqlExpanded() {
    this.secondSqlExpanded = !this.secondSqlExpanded;
  }

  applyDayPreset(preset: 'workdays' | 'everyday' | 'weekend') {
    if (preset === 'workdays') {
      this.days = new Set(['mon', 'tue', 'wed', 'thu', 'fri']);
      return;
    }
    if (preset === 'everyday') {
      this.days = new Set(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
      return;
    }
    this.days = new Set(['sat', 'sun']);
  }

  addToChipFromInput() {
    this.consumeInputToChips('to');
  }

  addCcChipFromInput() {
    this.consumeInputToChips('cc');
  }

  onChipInputKeydown(event: KeyboardEvent, target: 'to' | 'cc') {
    if (event.key === 'Enter' || event.key === ',' || event.key === ';' || event.key === 'Tab') {
      event.preventDefault();
      this.consumeInputToChips(target);
      return;
    }
    if (event.key === 'Backspace') {
      const input = target === 'to' ? this.toInput : this.ccInput;
      const chips = target === 'to' ? this.toChips : this.ccChips;
      if (!input && chips.length) chips.pop();
    }
  }

  onChipInputPaste(event: ClipboardEvent, target: 'to' | 'cc') {
    const pasted = event.clipboardData?.getData('text') || '';
    if (!pasted) return;
    event.preventDefault();
    this.consumeRawEmails(pasted, target);
  }

  removeChip(target: 'to' | 'cc', index: number) {
    const list = target === 'to' ? this.toChips : this.ccChips;
    list.splice(index, 1);
  }

  private consumeInputToChips(target: 'to' | 'cc') {
    const input = target === 'to' ? this.toInput : this.ccInput;
    this.consumeRawEmails(input, target);
    if (target === 'to') this.toInput = '';
    else this.ccInput = '';
  }

  private consumeRawEmails(raw: string, target: 'to' | 'cc') {
    const emails = this.parseEmails(raw);
    if (!emails.length) return;

    const invalid = emails.find((email) => !this.isValidEmail(email));
    if (invalid) {
      this.setRecipientError(
        target,
        `E-mail inválido ou fora do domínio gruporovema.com.br: ${invalid}`,
      );
      return;
    }
    this.setRecipientError(target, '');

    const list = target === 'to' ? this.toChips : this.ccChips;
    for (const email of emails) {
      if (list.includes(email)) continue;
      if (list.length >= this.maxRecipients) {
        this.setRecipientError(target, `Limite de ${this.maxRecipients} destinatários.`);
        return;
      }
      list.push(email);
    }
  }

  private flushPendingInputs() {
    this.consumeInputToChips('to');
    this.consumeInputToChips('cc');
  }

  private parseEmails(raw: string): string[] {
    return String(raw || '')
      .split(/[,\s;]+/)
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
  }

  private isValidEmail(value: string): boolean {
    return isGrupoEmail(value);
  }

  private setRecipientError(target: 'to' | 'cc', message: string) {
    if (target === 'to') this.recipientError = message;
    else this.ccError = message;
  }

  private loadReports() {
    if (this.reportsRequested || !this.canRunReports) return;
    this.reportsRequested = true;
    this.reportsLoading = true;
    this.reportService
      .listSchedulableReports()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (reports) => {
          this.reports.splice(0, this.reports.length, ...(reports || []));
          this.normalizeLoadedParams();
          this.reloadOptions();
          this.reportsLoading = false;
        },
        error: (err) => {
          this.reportsLoading = false;
          const fallback =
            err?.status === 403
              ? 'Você não tem permissão para agendar relatórios.'
              : 'Não foi possível carregar os relatórios.';
          this.snackBar.open(apiErrorMessage(err, fallback), 'OK', {
            duration: 3000,
          });
        },
      });
  }

  private normalizeToleranceEntries(
    tolerances: Record<string, number> | undefined,
  ): ToleranceEntry[] {
    if (!tolerances) return [];
    return Object.entries(tolerances).map(([field, value]) => ({
      field,
      value: Number.isFinite(value) ? String(value) : '',
    }));
  }

  private toToleranceRecord(entries: ToleranceEntry[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (const tolerance of entries) {
      const field = tolerance.field.trim();
      if (!field) continue;
      const numeric = Number(tolerance.value);
      if (!Number.isFinite(numeric) || numeric < 0) continue;
      out[field] = numeric;
    }
    return out;
  }

  private parseColumnList(raw: string): string[] {
    return raw
      .split(',')
      .map((column) => column.trim())
      .filter((column) => column.length > 0);
  }

  private validateAdvancedFields() {
    this.compareError = '';
    this.pdfError = '';
    this.toleranceError = '';

    if (this.source === 'SQL' && this.compareWithSap && !this.secondSql.trim()) {
      this.compareError = 'Informe o SQL da fonte SAP para comparar.';
    }

    if (this.source === 'SQL' && this.attachPdf) {
      const maxRows = Number(this.pdfMaxRows);
      if (!Number.isFinite(maxRows) || maxRows <= 0) {
        this.pdfError = 'Informe um limite de linhas para PDF maior que zero.';
      }
    }

    const isInvalidEntry = (tolerance: ToleranceEntry) => {
      const hasField = tolerance.field.trim().length > 0;
      const hasValue = tolerance.value.trim().length > 0;
      if (!hasField && !hasValue) return false;
      if (!hasField || !hasValue) return true;
      const numeric = Number(tolerance.value);
      return !Number.isFinite(numeric) || numeric < 0;
    };

    if (this.tolerances.some(isInvalidEntry) || this.tolerancePercents.some(isInvalidEntry)) {
      this.toleranceError = 'Tolerâncias devem ter campo e valor numérico >= 0.';
    }

    if (this.source === 'SQL' && this.compareWithSap && !this.compareError) {
      if (
        this.parseColumnList(this.comparisonColumnsText).length &&
        this.parseColumnList(this.comparisonIgnoreColumnsText).length
      ) {
        this.compareError = 'Use colunas comparadas OU colunas ignoradas, não os dois.';
      } else if (
        [
          ...this.parseColumnList(this.comparisonColumnsText),
          ...this.parseColumnList(this.comparisonIgnoreColumnsText),
          this.comparisonGroupBy.trim(),
          this.comparisonValueColumn.trim(),
        ].some((column) => column.includes(';'))
      ) {
        this.compareError = 'Nome de coluna não pode conter ";".';
      } else if (!Number.isFinite(Number(this.comparisonTopN)) || Number(this.comparisonTopN) < 0) {
        this.compareError = 'Informe um número de linhas de detalhe maior ou igual a zero.';
      }
    }
  }
}
