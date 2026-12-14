import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, Subject, throwError } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { DbInspectorService } from '../../services/db-inspector.service';
import { ReportService } from '../../services/report.service';
import {
  buildSchedulePayload,
  canonicalManualValue,
  EmailScheduleData,
  EmailScheduleDialogComponent,
  isGrupoEmail,
  resolveRelativeDate,
} from './email-schedule-dialog';

const listSchedulableReports = vi.fn().mockName('listSchedulableReports');

function create(data: Partial<EmailScheduleData>, permissions: string[] = [], admin = false) {
  TestBed.configureTestingModule({
    providers: [
      { provide: MAT_DIALOG_DATA, useValue: { sql: '', forceSchedule: true, ...data } },
      { provide: MatDialogRef, useValue: { close: vi.fn().mockName('close') } },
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
  listSchedulableReports.mockClear();
  listSchedulableReports.mockReturnValue(of([]));
  return TestBed.createComponent(EmailScheduleDialogComponent).componentInstance;
}

describe('EmailScheduleDialogComponent', () => {
  it('Relatorio exige REPORT_RUN e REPORT_READ (ou admin)', () => {
    expect(create({}).canRunReports).toBe(false);
    TestBed.resetTestingModule();
    expect(create({}, ['REPORT_RUN']).canRunReports).toBe(false);
    TestBed.resetTestingModule();
    expect(create({}, ['REPORT_RUN', 'REPORT_READ']).canRunReports).toBe(true);
    TestBed.resetTestingModule();
    expect(create({}, [], true).canRunReports).toBe(true);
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
    expect(create({}).canTest).toBe(false);
    TestBed.resetTestingModule();
    expect(create({}, ['EMAIL_TEST']).canTest).toBe(true);
  });

  it('query runner: recorrente so com EMAIL_SCHEDULE_WRITE (ou admin); sem ela fica imediato', () => {
    const noPerm = create({ forceSchedule: false, days: ['mon'] }, ['EMAIL_SEND']);
    expect(noPerm.canSchedule).toBe(false);
    expect(noPerm.scheduleEnabled).toBe(false);
    TestBed.resetTestingModule();
    expect(create({ forceSchedule: false }, ['EMAIL_SCHEDULE_WRITE']).canSchedule).toBe(true);
    TestBed.resetTestingModule();
    expect(create({ forceSchedule: false }, [], true).canSchedule).toBe(true);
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
    expect(dialog.legacyPdf).toBe(true);
    expect(dialog.source).toBe('SQL');
    expect(dialog.canSave).toBe(false);
  });

  it('legado: manter SQL libera salvar, sem reportId e com pdfMode scheduled_sql', () => {
    const dialog = create(legacy, reportPerms);
    dialog.chooseLegacy('keepSql');
    expect(dialog.canSave).toBe(true);
    const close = TestBed.inject(MatDialogRef).close as Mock;
    dialog.save();
    const payload = buildSchedulePayload(vi.mocked(close).mock.lastCall![0]);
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
    const save = vi
      .fn()
      .mockName('save')
      .mockReturnValue(
        throwError(() => ({ error: { message: 'Relatorio arquivado nao pode ser agendado' } })),
      );
    const dialog = create({ sql: 'select 1', to: 'a@gruporovema.com.br', subject: 's', save });
    const close = TestBed.inject(MatDialogRef).close as Mock;
    dialog.save();
    expect(save).toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(dialog.saveError).toBe('Relatorio arquivado nao pode ser agendado');
    expect(dialog.saving).toBe(false);
    expect(dialog.sql).toBe('select 1');
  });

  it('dialog fecha somente apos o sucesso da API', () => {
    const save = vi.fn().mockName('save').mockReturnValue(of({}));
    const dialog = create({ sql: 'select 1', to: 'a@gruporovema.com.br', subject: 's', save });
    const close = TestBed.inject(MatDialogRef).close as Mock;
    dialog.save();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('nao fecha enquanto salva e volta a fechar depois do erro', () => {
    const pending = new Subject<unknown>();
    const save = vi.fn().mockName('save').mockReturnValue(pending);
    const dialog = create({ sql: 'select 1', to: 'a@gruporovema.com.br', subject: 's', save });
    const ref = TestBed.inject(MatDialogRef) as unknown as {
      close: Mock;
      disableClose: boolean;
    };
    dialog.save();
    expect(dialog.saving).toBe(true);
    expect(ref.disableClose).toBe(true);
    dialog.cancel();
    expect(ref.close).not.toHaveBeenCalled();

    pending.error({ error: { message: 'erro' } });
    expect(ref.disableClose).toBe(false);
    dialog.cancel();
    expect(ref.close).toHaveBeenCalledTimes(1);
  });

  it('SQL com PDF nao vira Relatorio quando nao ha reportId', () => {
    const dialog = create({ attachPdf: true, pdfMode: 'report', to: 'a@gruporovema.com.br' });
    expect(dialog.source).toBe('SQL');
    expect(dialog.legacyPdf).toBe(false);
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
    expect(isGrupoEmail('a.b@gruporovema.com.br')).toBe(true);
    expect(isGrupoEmail('a@csc.gruporovema.com.br')).toBe(true);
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
      expect(isGrupoEmail(bad), bad).toBe(false);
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
        { provide: MatDialogRef, useValue: { close: vi.fn().mockName('close') } },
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

describe('opcoes de variaveis do relatorio', () => {
  beforeEach(() => {
    vi.useFakeTimers({ advanceTimeDelta: 1, shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const variables = [
    {
      key: 'fazenda',
      label: 'Fazenda',
      type: 'string',
      required: false,
      multiple: true,
      defaultValue: null,
      orderIndex: 0,
      optionsSql: 'select 1',
    },
    {
      key: 'talhao',
      label: 'Talhao',
      type: 'string',
      required: false,
      multiple: false,
      defaultValue: null,
      orderIndex: 1,
      optionsSql: 'select 2',
    },
    {
      key: 'ini',
      label: 'Inicio',
      type: 'date',
      required: false,
      multiple: false,
      defaultValue: null,
      orderIndex: 2,
    },
  ];
  const listVariableOptions = vi.fn().mockName('listVariableOptions');

  function setup(data: Partial<EmailScheduleData> = {}) {
    listVariableOptions.mockClear();
    listVariableOptions.mockImplementation((_id: string, key: string) =>
      of([{ valor: `${key}-1`, descricao: `Opcao ${key}` }]),
    );
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: { sql: '', forceSchedule: true, source: 'REPORT', ...data },
        },
        { provide: MatDialogRef, useValue: { close: vi.fn().mockName('close') } },
        { provide: DbInspectorService, useValue: {} },
        {
          provide: ReportService,
          useValue: {
            listSchedulableReports: () => of([{ id: 'r1', name: 'R', variables }]),
            listVariableOptions,
          },
        },
        { provide: AuthService, useValue: { hasPermission: () => true, isAdmin: () => true } },
      ],
    });
    return TestBed.createComponent(EmailScheduleDialogComponent).componentInstance;
  }

  it('carrega as opcoes ao escolher o relatorio', () => {
    const dialog = setup();
    dialog.onReportChange('r1');
    expect(listVariableOptions).toHaveBeenCalledTimes(2);
    expect(dialog.optionsByKey['fazenda']).toEqual([
      { value: 'fazenda-1', label: 'Opcao fazenda' },
    ]);
  });

  it('recarrega so as listas afetadas, com valores atuais (data relativa vira ISO)', () => {
    const dialog = setup();
    dialog.onReportChange('r1');
    listVariableOptions.mockClear();
    dialog.multiParams['fazenda'] = ['5', '6'];
    dialog.reportParams['ini'] = '@hoje';
    dialog.reloadOptions();
    const byKey = Object.fromEntries(
      vi.mocked(listVariableOptions).mock.calls.map((a) => [a[1], a[2]]),
    );
    expect(Object.keys(byKey)).toEqual(['fazenda', 'talhao']);
    expect(byKey['talhao']).toEqual({ fazenda: ['5', '6'], ini: resolveRelativeDate('@hoje') });
    expect(byKey['fazenda']).toEqual({ ini: resolveRelativeDate('@hoje') });
    listVariableOptions.mockClear();
    dialog.reloadOptions();
    expect(listVariableOptions).not.toHaveBeenCalled();
  });

  it('valor salvo fora da lista continua selecionavel (rotulo = valor)', () => {
    const dialog = setup({
      reportId: 'r1',
      reportParams: { fazenda: ['legado'], talhao: 'antigo' },
    });
    dialog.reloadOptions();
    expect(dialog.optionsByKey['fazenda'].map((o) => o.value)).toContain('legado');
    expect(dialog.optionsByKey['talhao'][0]).toEqual({ value: 'antigo', label: 'antigo' });
    expect(dialog.multiParams['fazenda']).toEqual(['legado']);
  });

  it('data: opcoes em ordem, "Data especifica" por ultimo e sem pre-selecao', () => {
    const dialog = setup();
    dialog.onReportChange('r1');
    expect(dialog.dateChoiceOptions.map((o) => o.label)).toEqual([
      'Hoje',
      'Ontem',
      'Início do mês',
      'Fim do mês',
      'Início do mês anterior',
      'Fim do mês anterior',
      'Início da semana anterior (seg)',
      'Fim da semana anterior (dom)',
      'Data específica…',
    ]);
    expect(dialog.dateChoice('ini')).toBe('');
  });

  it('data: o campo de data so existe com "Data especifica"; o valor segue ISO ou token', () => {
    const dialog = setup();
    dialog.onReportChange('r1');
    dialog.setDateChoice('ini', '@ontem');
    expect(dialog.dateChoice('ini')).toBe('@ontem');
    expect(dialog.reportParams['ini']).toBe('@ontem');
    dialog.setDateChoice('ini', 'fixed');
    expect(dialog.dateChoice('ini')).toBe('fixed');
    expect(dialog.reportParams['ini']).toBe('');
    dialog.reportParams['ini'] = '2026-01-31';
    expect(dialog.dateChoice('ini')).toBe('fixed');
  });

  it('data multipla: token vira item na hora; data especifica so apos escolher e digitar', () => {
    const dialog = setup();
    const v = { ...variables[2], multiple: true } as never;
    dialog.onMultiDateChoice(v, '@hoje');
    expect(dialog.multiParams['ini']).toEqual(['@hoje']);
    expect(dialog.draftChoice('ini')).toBe('');
    dialog.onMultiDateChoice(v, 'fixed');
    expect(dialog.draftChoice('ini')).toBe('fixed');
    dialog.onMultiDateValue(v, '2026-02-01');
    expect(dialog.multiParams['ini']).toEqual(['@hoje', '2026-02-01']);
    expect(dialog.draftChoice('ini')).toBe('');
  });

  describe('respostas assincronas controladas', () => {
    type Req = {
      key: string;
      params: any;
      subject: Subject<any>;
    };
    let reqs: Req[];
    const talhaoReqs = () => reqs.filter((r) => r.key === 'talhao');
    // Testes de salvar trocam o tipo da variavel compartilhada.
    afterEach(
      () =>
        ((
          variables[1] as {
            type: string;
          }
        ).type = 'string'),
    );

    function setupAsync() {
      const dialog = setup();
      reqs = [];
      listVariableOptions.mockImplementation((_id: string, key: string, params: any) => {
        const subject = new Subject<any>();
        reqs.push({ key, params, subject });
        return subject;
      });
      dialog.onReportChange('r1');
      return dialog;
    }

    it('A->B->A: cancela as requisicoes antigas e vale so a ultima', () => {
      const dialog = setupAsync();
      dialog.multiParams['fazenda'] = ['A'];
      dialog.reloadOptions();
      dialog.multiParams['fazenda'] = ['B'];
      dialog.reloadOptions();
      dialog.multiParams['fazenda'] = ['A'];
      dialog.reloadOptions();
      const [, a1, b, a2] = talhaoReqs();
      expect(a1.subject.observed).toBe(false);
      expect(b.subject.observed).toBe(false);
      expect(a2.subject.observed).toBe(true);
      a1.subject.next([{ valor: 'velho', descricao: 'velho' }]);
      b.subject.next([{ valor: 'b', descricao: 'B' }]);
      expect(dialog.optionsLoading['talhao']).toBe(true);
      a2.subject.next([{ valor: 'a', descricao: 'A' }]);
      expect(dialog.optionsByKey['talhao']).toEqual([{ value: 'a', label: 'A' }]);
      expect(dialog.optionsLoading['talhao']).toBe(false);
    });

    it('falha mostra erro, nao guarda a assinatura e "Tentar novamente" busca de novo', () => {
      const dialog = setupAsync();
      const before = talhaoReqs().length;
      talhaoReqs()[0].subject.error(new Error('x'));
      expect(dialog.optionsError['talhao']).toBe(true);
      expect(dialog.optionsLoading['talhao']).toBe(false);
      dialog.retryOptions('talhao');
      expect(talhaoReqs().length).toBe(before + 1);
      expect(dialog.optionsError['talhao']).toBe(false);
      talhaoReqs()[before].subject.next([{ valor: 't', descricao: 'T' }]);
      expect(dialog.optionsByKey['talhao']).toEqual([{ value: 't', label: 'T' }]);
    });

    it('virgula dentro do valor continua um unico valor na cascata', () => {
      const dialog = setupAsync();
      dialog.multiParams['fazenda'] = ['Matriz, Porto Velho', 'Outra'];
      dialog.reloadOptions();
      expect(talhaoReqs().pop()!.params).toEqual({ fazenda: ['Matriz, Porto Velho', 'Outra'] });
    });

    it('lista cortada no limite aceita valor digitado; destruir cancela as requisicoes', () => {
      const dialog = setupAsync();
      const full = Array.from({ length: 100 }, (_, i) => ({ valor: `v${i}`, descricao: `V${i}` }));
      talhaoReqs()[0].subject.next(full);
      expect(dialog.optionsTruncated['talhao']).toBe(true);
      dialog.manualDraft['talhao'] = ' v101 ';
      dialog.addManualValue(dialog['reportVariables'].find((v) => v.key === 'talhao')!);
      expect(dialog.reportParams['talhao']).toBe('v101');
      expect(dialog.optionsByKey['talhao'][0]).toEqual({ value: 'v101', label: 'v101' });
      expect(reqs.find((r) => r.key === 'fazenda')!.subject.observed).toBe(true);
      dialog.ngOnDestroy();
      expect(reqs.some((r) => r.subject.observed)).toBe(false);
    });
    it('lista fica invalidada durante o debounce e apos falha (valor salvo segue selecionado)', async () => {
      const dialog = setupAsync();
      dialog.reportParams['talhao'] = 'salvo';
      talhaoReqs()[0].subject.next([{ valor: 'velho', descricao: 'Velho' }]);
      dialog.multiParams['fazenda'] = ['A'];
      dialog.ngDoCheck();
      const n = talhaoReqs().length;
      expect(dialog.optionsLoading['talhao']).toBe(true);
      expect(dialog.optionsByKey['talhao']).toEqual([{ value: 'salvo', label: 'salvo' }]);
      await vi.advanceTimersByTimeAsync(300);
      expect(talhaoReqs().length).toBe(n + 1);
      talhaoReqs()[n].subject.error(new Error('x'));
      expect(dialog.optionsError['talhao']).toBe(true);
      expect(dialog.optionsByKey['talhao']).toEqual([{ value: 'salvo', label: 'salvo' }]);
    });

    it('formatos manuais: invalidos recusados e validos canonicalizados', () => {
      const bad = (t: any, v: string) => canonicalManualValue(t, v, 'X').error;
      expect(bad('number', '0x10')).toBeTruthy();
      expect(bad('number', '1e5')).toBeTruthy();
      expect(bad('date', '2026-02-30')).toBeTruthy();
      expect(bad('datetime', '12/31/2026')).toBeTruthy();
      expect(bad('datetime', '2026-02-30T10:00')).toBeTruthy();
      expect(canonicalManualValue('number', ' +12.50 ', 'X').value).toBe('12.50');
      expect(canonicalManualValue('number', '-3', 'X').value).toBe('-3');
      expect(canonicalManualValue('date', '2026-02-28', 'X').value).toBe('2026-02-28');
      expect(canonicalManualValue('datetime', '2026-02-28 10:30', 'X').value).toBe(
        '2026-02-28T10:30:00',
      );
    });

    it('salvar inclui rascunho manual valido e bloqueia o invalido', () => {
      const dialog = setupAsync();
      (dialog as any).source = 'REPORT';
      dialog.toChips = ['a@gruporovema.com.br'];
      dialog.subject = 's';
      dialog.optionsTruncated['talhao'] = true;
      dialog.manualDraft['talhao'] = 'abc';
      const v = dialog.reportVariables.find((x) => x.key === 'talhao')!;
      (v as any).type = 'number';
      dialog.save();
      expect(dialog.manualError['talhao']).toBeTruthy();
      expect(dialog.reportParams['talhao']).toBeUndefined();
      dialog.manualDraft['talhao'] = '7';
      dialog.save();
      expect(dialog.reportParams['talhao']).toBe('7');
      expect(dialog.manualError['talhao']).toBe('');
    });

    it('rascunho invalido some quando a lista deixa de ser cortada e nao bloqueia o salvar', () => {
      const dialog = setupAsync();
      (dialog as any).source = 'REPORT';
      dialog.toChips = ['a@gruporovema.com.br'];
      dialog.subject = 's';
      (dialog.reportVariables.find((x) => x.key === 'talhao') as any).type = 'number';
      talhaoReqs()[0].subject.next(
        Array.from({ length: 100 }, (_, i) => ({ valor: `${i}`, descricao: `${i}` })),
      );
      dialog.manualDraft['talhao'] = 'abc';
      dialog.save();
      expect(dialog.manualError['talhao']).toBeTruthy();
      dialog.multiParams['fazenda'] = ['A'];
      dialog.retryOptions('talhao');
      talhaoReqs()
        .pop()!
        .subject.next([{ valor: '1', descricao: '1' }]);
      expect(dialog.optionsTruncated['talhao']).toBe(false);
      expect(dialog.manualDraft['talhao']).toBe('');
      expect(dialog.manualError['talhao']).toBe('');
      dialog.save();
      expect(dialog.manualError['talhao']).toBe('');
    });

    it('rascunho manual sobrevive ao recarregamento enquanto a lista segue cortada', () => {
      const dialog = setupAsync();
      const full = () =>
        Array.from({ length: 100 }, (_, i) => ({ valor: `${i}`, descricao: `${i}` }));
      talhaoReqs()[0].subject.next(full());
      dialog.manualDraft['talhao'] = 'abc';
      dialog.multiParams['fazenda'] = ['A'];
      dialog.ngDoCheck();
      expect(dialog.manualDraft['talhao']).toBe('abc');
      expect(dialog.optionsTruncated['talhao']).toBe(true);
      dialog.reloadOptions();
      talhaoReqs().pop()!.subject.next(full());
      expect(dialog.manualDraft['talhao']).toBe('abc');
      dialog.multiParams['fazenda'] = ['B'];
      dialog.ngDoCheck();
      dialog.reloadOptions();
      talhaoReqs()
        .pop()!
        .subject.next([{ valor: '1', descricao: '1' }]);
      expect(dialog.manualDraft['talhao']).toBe('');
    });

    it('valor manual invalido para o tipo e recusado com mensagem', () => {
      const dialog = setupAsync();
      const v = { ...variables[1], type: 'number' } as never;
      dialog.manualDraft['talhao'] = 'abc';
      dialog.addManualValue(v);
      expect(dialog.manualError['talhao']).toContain('esperado número');
      expect(dialog.reportParams['talhao']).toBeUndefined();
      dialog.manualDraft['talhao'] = '12';
      dialog.addManualValue(v);
      expect(dialog.manualError['talhao']).toBe('');
      expect(dialog.reportParams['talhao']).toBe('12');
    });
  });

  it('destruir antes dos relatorios carregarem nao dispara requisicoes de opcoes', () => {
    const reports$ = new Subject<any[]>();
    const spy = vi.fn().mockName('listVariableOptions').mockReturnValue(of([]));
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: { sql: '', forceSchedule: true, source: 'REPORT', reportId: 'r1' },
        },
        { provide: MatDialogRef, useValue: { close: vi.fn().mockName('close') } },
        { provide: DbInspectorService, useValue: {} },
        {
          provide: ReportService,
          useValue: { listSchedulableReports: () => reports$, listVariableOptions: spy },
        },
        { provide: AuthService, useValue: { hasPermission: () => true, isAdmin: () => true } },
      ],
    });
    const dialog = TestBed.createComponent(EmailScheduleDialogComponent).componentInstance;
    dialog.ngOnDestroy();
    expect(reports$.observed).toBe(false);
    reports$.next([{ id: 'r1', name: 'R', variables }]);
    dialog.reloadOptions();
    expect(spy).not.toHaveBeenCalled();
  });

  it('resolveRelativeDate', () => {
    const now = new Date(2026, 11, 2); // quarta
    expect(resolveRelativeDate('@ontem', now)).toBe('2026-12-01');
    expect(resolveRelativeDate('@fim_mes', now)).toBe('2026-12-31');
    expect(resolveRelativeDate('@inicio_semana_anterior', now)).toBe('2026-11-23');
    expect(resolveRelativeDate('@fim_semana_anterior', now)).toBe('2026-11-29');
    expect(resolveRelativeDate('2026-01-01', now)).toBeNull();
  });
});
