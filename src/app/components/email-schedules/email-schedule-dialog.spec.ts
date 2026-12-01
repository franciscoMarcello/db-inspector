import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, Subject, throwError } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { DbInspectorService } from '../../services/db-inspector.service';
import { ReportService } from '../../services/report.service';
import {
  buildSchedulePayload,
  EmailScheduleData,
  EmailScheduleDialogComponent,
  isGrupoEmail,
} from './email-schedule-dialog';

const listSchedulableReports = jasmine.createSpy('listSchedulableReports');

function create(data: Partial<EmailScheduleData>, permissions: string[] = [], admin = false) {
  TestBed.configureTestingModule({
    providers: [
      { provide: MAT_DIALOG_DATA, useValue: { sql: '', forceSchedule: true, ...data } },
      { provide: MatDialogRef, useValue: { close: jasmine.createSpy('close') } },
      { provide: DbInspectorService, useValue: {} },
      { provide: ReportService, useValue: { listSchedulableReports } },
      {
        provide: AuthService,
        useValue: {
          hasPermission: (p: string) => permissions.includes(p),
          isAdmin: () => admin,
        },
      },
    ],
  });
  listSchedulableReports.calls.reset();
  listSchedulableReports.and.returnValue(of([]));
  return TestBed.createComponent(EmailScheduleDialogComponent).componentInstance;
}

describe('EmailScheduleDialogComponent', () => {
  it('Relatorio exige REPORT_RUN e REPORT_READ (ou admin)', () => {
    expect(create({}).canRunReports).toBeFalse();
    TestBed.resetTestingModule();
    expect(create({}, ['REPORT_RUN']).canRunReports).toBeFalse();
    TestBed.resetTestingModule();
    expect(create({}, ['REPORT_RUN', 'REPORT_READ']).canRunReports).toBeTrue();
    TestBed.resetTestingModule();
    expect(create({}, [], true).canRunReports).toBeTrue();
  });

  it('o seletor de relatorios so carrega com origem Relatorio e permissao', () => {
    const perms = ['REPORT_RUN', 'REPORT_READ'];
    create({}, perms);
    expect(listSchedulableReports).not.toHaveBeenCalled();
    TestBed.resetTestingModule();
    create({ source: 'REPORT' }, []);
    expect(listSchedulableReports).not.toHaveBeenCalled();
    TestBed.resetTestingModule();
    const dialog = create({}, perms);
    dialog.setSource('REPORT');
    expect(listSchedulableReports).toHaveBeenCalledTimes(1);
    TestBed.resetTestingModule();
    create({ source: 'REPORT' }, perms);
    expect(listSchedulableReports).toHaveBeenCalledTimes(1);
  });

  it('enviar teste exige EMAIL_TEST', () => {
    expect(create({}).canTest).toBeFalse();
    TestBed.resetTestingModule();
    expect(create({}, ['EMAIL_TEST']).canTest).toBeTrue();
  });

  it('query runner: recorrente so com EMAIL_SCHEDULE_WRITE (ou admin); sem ela fica imediato', () => {
    const noPerm = create({ forceSchedule: false, days: ['mon'] }, ['EMAIL_SEND']);
    expect(noPerm.canSchedule).toBeFalse();
    expect(noPerm.scheduleEnabled).toBeFalse();
    TestBed.resetTestingModule();
    expect(create({ forceSchedule: false }, ['EMAIL_SCHEDULE_WRITE']).canSchedule).toBeTrue();
    TestBed.resetTestingModule();
    expect(create({ forceSchedule: false }, [], true).canSchedule).toBeTrue();
  });

  const legacy = {
    source: 'SQL' as const,
    sql: 'select 1',
    attachPdf: true,
    pdfMode: 'report' as const,
    reportId: 'r-9',
    to: 'a@gruporovema.com.br',
    subject: 'x',
  };
  const reportPerms = ['REPORT_RUN', 'REPORT_READ'];

  it('agendamento legado nao troca de origem sozinho e bloqueia salvar ate escolher', () => {
    const dialog = create(legacy, reportPerms);
    expect(dialog.legacyPdf).toBeTrue();
    expect(dialog.source).toBe('SQL');
    expect(dialog.canSave).toBeFalse();
  });

  it('legado: manter SQL libera salvar, sem reportId e com pdfMode scheduled_sql', () => {
    const dialog = create(legacy, reportPerms);
    dialog.chooseLegacy('keepSql');
    expect(dialog.canSave).toBeTrue();
    const close = TestBed.inject(MatDialogRef).close as jasmine.Spy;
    dialog.save();
    const payload = buildSchedulePayload(close.calls.mostRecent().args[0]);
    expect(payload.source).toBe('SQL');
    expect(payload.reportId).toBeUndefined();
    expect(payload.pdfMode).toBe('scheduled_sql');
  });

  it('legado: converter vira Relatorio com o reportId e carrega o seletor', () => {
    const dialog = create(legacy, reportPerms);
    dialog.chooseLegacy('convert');
    expect(dialog.source).toBe('REPORT');
    expect(dialog.reportId).toBe('r-9');
    expect(listSchedulableReports).toHaveBeenCalled();
  });

  it('legado: converter e ignorado sem permissao de relatorios', () => {
    const dialog = create(legacy, []);
    dialog.chooseLegacy('convert');
    expect(dialog.legacyChoice).toBeNull();
    expect(dialog.source).toBe('SQL');
  });

  it('dialog fica aberto e mostra o erro do backend quando salvar falha', () => {
    const save = jasmine
      .createSpy('save')
      .and.returnValue(
        throwError(() => ({ error: { message: 'Relatorio arquivado nao pode ser agendado' } })),
      );
    const dialog = create({ sql: 'select 1', to: 'a@gruporovema.com.br', subject: 's', save });
    const close = TestBed.inject(MatDialogRef).close as jasmine.Spy;
    dialog.save();
    expect(save).toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(dialog.saveError).toBe('Relatorio arquivado nao pode ser agendado');
    expect(dialog.saving).toBeFalse();
    expect(dialog.sql).toBe('select 1');
  });

  it('dialog fecha somente apos o sucesso da API', () => {
    const save = jasmine.createSpy('save').and.returnValue(of({}));
    const dialog = create({ sql: 'select 1', to: 'a@gruporovema.com.br', subject: 's', save });
    const close = TestBed.inject(MatDialogRef).close as jasmine.Spy;
    dialog.save();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('nao fecha enquanto salva e volta a fechar depois do erro', () => {
    const pending = new Subject<unknown>();
    const save = jasmine.createSpy('save').and.returnValue(pending);
    const dialog = create({ sql: 'select 1', to: 'a@gruporovema.com.br', subject: 's', save });
    const ref = TestBed.inject(MatDialogRef) as unknown as {
      close: jasmine.Spy;
      disableClose: boolean;
    };
    dialog.save();
    expect(dialog.saving).toBeTrue();
    expect(ref.disableClose).toBeTrue();
    dialog.cancel();
    expect(ref.close).not.toHaveBeenCalled();

    pending.error({ error: { message: 'erro' } });
    expect(ref.disableClose).toBeFalse();
    dialog.cancel();
    expect(ref.close).toHaveBeenCalledTimes(1);
  });

  it('SQL com PDF nao vira Relatorio quando nao ha reportId', () => {
    const dialog = create({ attachPdf: true, pdfMode: 'report', to: 'a@gruporovema.com.br' });
    expect(dialog.source).toBe('SQL');
    expect(dialog.legacyPdf).toBeFalse();
  });
});

describe('payload de fonte SQL', () => {
  const base = {
    source: 'SQL',
    frequency: 'DAILY',
    monthDay: 1,
    reportParams: {},
    sql: 'select 1',
    reportId: 'r-9',
    attachPdf: true,
    attachXlsx: true,
    time: '08:00',
    days: [],
  } as unknown as Parameters<typeof buildSchedulePayload>[0];

  it('nunca manda pdfMode report nem reportId', () => {
    const p = buildSchedulePayload(base);
    expect(p.pdfMode).toBe('scheduled_sql');
    expect(p.reportId).toBeUndefined();
  });

  it('sem PDF nao manda pdfMode', () => {
    expect(buildSchedulePayload({ ...base, attachPdf: false }).pdfMode).toBeUndefined();
  });

  it('fonte REPORT nao manda pdfMode', () => {
    expect(buildSchedulePayload({ ...base, source: 'REPORT' }).pdfMode).toBeUndefined();
  });
});

describe('isGrupoEmail', () => {
  it('aceita o dominio e subdominios', () => {
    expect(isGrupoEmail('a.b@gruporovema.com.br')).toBeTrue();
    expect(isGrupoEmail('a@csc.gruporovema.com.br')).toBeTrue();
  });

  it('rejeita casos invalidos', () => {
    for (const bad of [
      'a..b@gruporovema.com.br',
      'a.@gruporovema.com.br',
      'a@',
      '@gruporovema.com.br',
      '<a@gruporovema.com.br>',
      'a@gruporovema.com.br.evil.com',
      'a@evilgruporovema.com.br',
      'a@outro.com',
      '',
    ]) {
      expect(isGrupoEmail(bad)).withContext(bad).toBeFalse();
    }
  });

  it('nao gera destinatario a partir de separadores vazios', () => {
    const dialog = create({});
    dialog.toInput = ',,;';
    dialog.addToChipFromInput();
    expect(dialog.toChips).toEqual([]);
    dialog.toInput = 'a@gruporovema.com.br,';
    dialog.addToChipFromInput();
    expect(dialog.toChips).toEqual(['a@gruporovema.com.br']);
    dialog.toInput = 'Fulano <a@gruporovema.com.br>';
    dialog.addToChipFromInput();
    expect(dialog.recipientError).toContain('inválido');
  });
});

describe('reportParams com variaveis multiplas', () => {
  const variables = [
    {
      key: 'filiais',
      label: 'Filiais',
      type: 'string',
      required: true,
      multiple: true,
      defaultValue: null,
      orderIndex: 0,
    },
    {
      key: 'datas',
      label: 'Datas',
      type: 'date',
      required: false,
      multiple: true,
      defaultValue: null,
      orderIndex: 1,
    },
    {
      key: 'ref',
      label: 'Ref',
      type: 'date',
      required: false,
      multiple: false,
      defaultValue: null,
      orderIndex: 2,
    },
  ];

  function withReport(data: Partial<EmailScheduleData>) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: { sql: '', forceSchedule: true, source: 'REPORT', reportId: 'r', ...data },
        },
        { provide: MatDialogRef, useValue: { close: jasmine.createSpy('close') } },
        { provide: DbInspectorService, useValue: {} },
        {
          provide: ReportService,
          useValue: { listSchedulableReports: () => of([{ id: 'r', name: 'R', variables }]) },
        },
        { provide: AuthService, useValue: { hasPermission: () => true, isAdmin: () => false } },
      ],
    });
    return TestBed.createComponent(EmailScheduleDialogComponent).componentInstance;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const params = (d: any) => d.cleanReportParams();
  const variable = (key: string) => variables.find((v) => v.key === key) as never;

  it('preserva virgula dentro do valor e envia array so nas multiplas', () => {
    const dialog = withReport({});
    dialog.multiDraft['filiais'] = 'Matriz, Porto Velho';
    dialog.addMultiItem(variable('filiais'));
    dialog.multiDraft['filiais'] = 'Filial 2';
    dialog.addMultiItem(variable('filiais'));
    dialog.reportParams['ref'] = '@ontem';
    expect(params(dialog)).toEqual({
      filiais: ['Matriz, Porto Velho', 'Filial 2'],
      ref: '@ontem',
    });
  });

  it('datas multiplas aceitam tokens relativos e data fixa como itens', () => {
    const dialog = withReport({});
    dialog.multiDraftChoice['datas'] = '@hoje';
    dialog.addMultiItem(variable('datas'));
    dialog.multiDraftChoice['datas'] = 'fixed';
    dialog.multiDraft['datas'] = '2026-12-01';
    dialog.addMultiItem(variable('datas'));
    expect(dialog.multiParams['datas']).toEqual(['@hoje', '2026-12-01']);
  });

  it('obrigatoria multipla vazia bloqueia e preenchida libera', () => {
    const dialog = withReport({});
    expect(dialog.missingRequiredParams.length).toBe(1);
    dialog.multiDraft['filiais'] = 'A';
    dialog.addMultiItem(variable('filiais'));
    expect(dialog.missingRequiredParams.length).toBe(0);
  });

  it('edicao: array vira itens e string legada vira um item', () => {
    const fromArray = withReport({ reportParams: { filiais: ['A, B', 'C'], ref: '@hoje' } });
    expect(fromArray.multiParams['filiais']).toEqual(['A, B', 'C']);
    expect(fromArray.reportParams['ref']).toBe('@hoje');

    TestBed.resetTestingModule();
    const legacy = withReport({ reportParams: { filiais: 'A, B' } });
    expect(legacy.multiParams['filiais']).toEqual(['A, B']);
    expect(legacy.reportParams['filiais']).toBeUndefined();
  });
});
