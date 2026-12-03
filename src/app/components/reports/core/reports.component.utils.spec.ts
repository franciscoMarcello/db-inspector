import {
  buildParamsForOptions,
  buildRunParams,
  formatVariableLabel,
  summarizeFilterValue,
} from './reports.component.utils';
import { ReportVariable } from '../../../services/report.service';

describe('formatVariableLabel', () => {
  it('transforma chave snake_case em rotulo legivel', () => {
    expect(formatVariableLabel('data_inicial')).toBe('Data inicial');
    expect(formatVariableLabel('data_inicial', 'data_inicial')).toBe('Data inicial');
  });

  it('transforma camelCase e chaves com ponto ou hifen', () => {
    expect(formatVariableLabel('dataInicial')).toBe('Data inicial');
    expect(formatVariableLabel('safra.ano')).toBe('Safra ano');
    expect(formatVariableLabel('codigo-item')).toBe('Codigo item');
  });

  it('mantem o rotulo definido pelo autor do relatorio', () => {
    expect(formatVariableLabel('safra', 'Safra 2025')).toBe('Safra 2025');
    expect(formatVariableLabel('item', 'Item')).toBe('Item');
  });

  it('cai na chave quando o rotulo e vazio', () => {
    expect(formatVariableLabel('item', '')).toBe('Item');
    expect(formatVariableLabel('item', null)).toBe('Item');
  });

  it('rotulo em snake_case diferente da chave tambem e formatado', () => {
    expect(formatVariableLabel('dt_ini', 'data_inicial')).toBe('Data inicial');
  });
});

describe('summarizeFilterValue', () => {
  const variable = (over: Partial<ReportVariable>): ReportVariable => ({
    key: 'k',
    label: 'K',
    type: 'string',
    required: false,
    multiple: false,
    defaultValue: null,
    orderIndex: 0,
    ...over,
  });

  it('sem valor nem padrao devolve vazio', () => {
    expect(summarizeFilterValue(variable({}), '', '')).toBe('');
  });

  it('data vira dd/mm/aaaa', () => {
    expect(summarizeFilterValue(variable({ type: 'date' }), '2026-11-04', '')).toBe('04/11/2026');
  });

  it('usa o texto da opcao escolhida e, sem valor, o padrao do relatorio', () => {
    expect(summarizeFilterValue(variable({}), '30', 'A01 - Curral 1')).toBe('A01 - Curral 1');
    expect(summarizeFilterValue(variable({ defaultValue: '5' }), '', '')).toBe('5');
  });

  it('busca digitada sem opcao escolhida nao aparece como filtro', () => {
    expect(summarizeFilterValue(variable({}), '', 'A0')).toBe('');
    expect(summarizeFilterValue(variable({ defaultValue: 'Todos' }), '', 'A0')).toBe('Todos');
  });

  it('datetime mantem a hora; date mostra so o dia', () => {
    expect(summarizeFilterValue(variable({ type: 'datetime' }), '2026-11-04T08:30', '')).toBe(
      '04/11/2026 08:30',
    );
    expect(summarizeFilterValue(variable({ type: 'date' }), '2026-11-04T08:30', '')).toBe(
      '04/11/2026',
    );
  });

  it('multipla escolha mostra os rotulos e resume acima de tres', () => {
    const labels = { '1': 'A01', '2': 'A02', '3': 'A03', '4': 'A04', '5': 'A05' };
    const multi = variable({ multiple: true });
    expect(summarizeFilterValue(multi, '1,2', '', labels)).toBe('A01, A02');
    expect(summarizeFilterValue(multi, '1,2,3,4,5', '', labels)).toBe('A01, A02, A03 e mais 2');
  });
});

describe('datetime enviado no formato ISO com T (backend LocalDateTime.parse)', () => {
  const dt = (multiple: boolean, key = 'dh') =>
    ({
      key,
      label: key,
      type: 'datetime',
      required: false,
      multiple,
      defaultValue: null,
      orderIndex: 0,
    }) as ReportVariable;

  it('tela de execucao: unico e multiplo, de datetime-local, espaco ou ISO', () => {
    const single = buildRunParams([dt(false)], { dh: '2026-11-04T08:30' });
    expect(single.params).toEqual({ dh: '2026-11-04T08:30:00' });
    const spaced = buildRunParams([dt(false)], { dh: '2026-11-04 08:30:15' });
    expect(spaced.params).toEqual({ dh: '2026-11-04T08:30:15' });
    const multi = buildRunParams([dt(true)], { dh: '2026-11-04T08:30,2026-11-05 09:00:00' });
    expect(multi.params).toEqual({ dh: ['2026-11-04T08:30:00', '2026-11-05T09:00:00'] });
  });

  it('opcoes: unico e multiplo (string e array) seguem o mesmo formato', () => {
    expect(buildParamsForOptions([dt(false)], { dh: '2026-11-04T08:30' }, 'x')).toEqual({
      dh: '2026-11-04T08:30:00',
    });
    expect(
      buildParamsForOptions([dt(true)], { dh: '2026-11-04T08:30,2026-11-05T09:00' }, 'x'),
    ).toEqual({
      dh: ['2026-11-04T08:30:00', '2026-11-05T09:00:00'],
    });
  });

  it('fracao de segundos e preservada (espaco ou T) e offset invalido e rejeitado', () => {
    const run = (v: string) => buildRunParams([dt(false)], { dh: v });
    expect(run('2026-11-04T08:30:00.123').params).toEqual({ dh: '2026-11-04T08:30:00.123' });
    expect(run('2026-11-04 08:30:15.123456789').params).toEqual({
      dh: '2026-11-04T08:30:15.123456789',
    });
    expect(run('2026-11-04T08:30:00.5-04:00').params).toEqual({
      dh: '2026-11-04T08:30:00.5-04:00',
    });
    expect(buildParamsForOptions([dt(false)], { dh: '2026-11-04T08:30:00.123' }, 'x')).toEqual({
      dh: '2026-11-04T08:30:00.123',
    });
    expect(run('2026-02-30T08:30:00Z').error).toBeTruthy();
    expect(run('2026-11-04T08:30:00+25:00').error).toBeTruthy();
  });

  it('offset/Z segue intacto e local nao passa pelo fuso do navegador', () => {
    const run = (v: string) => buildRunParams([dt(false)], { dh: v }).params;
    expect(run('2026-11-04T08:30:00-04:00')).toEqual({ dh: '2026-11-04T08:30:00-04:00' });
    expect(run('2026-11-04T08:30:00Z')).toEqual({ dh: '2026-11-04T08:30:00Z' });
    expect(buildParamsForOptions([dt(false)], { dh: '2026-11-04T08:30:00-04:00' }, 'x')).toEqual({
      dh: '2026-11-04T08:30:00-04:00',
    });
    expect(buildRunParams([dt(false)], { dh: '2026-02-30T08:30' }).error).toBeTruthy();
  });
});

describe('numero sem perda de precisao', () => {
  const num = (multiple: boolean) =>
    ({
      key: 'n',
      label: 'n',
      type: 'number',
      required: false,
      multiple,
      defaultValue: null,
      orderIndex: 0,
    }) as ReportVariable;

  it('expoente e decimais fora da precisao seguem como texto', () => {
    const run = (n: string) => buildParamsForOptions([num(false)], { n }, 'x');
    expect(run('9.007199254740993e15')).toEqual({ n: '9.007199254740993e15' });
    expect(run('1e-325')).toEqual({ n: '1e-325' });
    expect(run('1e3')).toEqual({ n: '1e3' });
    expect(run('-0.5')).toEqual({ n: -0.5 });
    expect(buildRunParams([num(false)], { n: '1e3' }).params).toEqual({ n: '1e3' });
    expect(run('abc')).toEqual({});
  });

  it('inteiro grande segue como texto; decimal comum e inteiro seguro continuam numeros', () => {
    expect(buildParamsForOptions([num(false)], { n: '9007199254740993' }, 'x')).toEqual({
      n: '9007199254740993',
    });
    expect(
      buildParamsForOptions([num(true)], { n: ['9007199254740993', '0.1', '5'] }, 'x'),
    ).toEqual({
      n: ['9007199254740993', 0.1, 5],
    });
    expect(buildRunParams([num(false)], { n: '0.1' }).params).toEqual({ n: 0.1 });
  });
});
