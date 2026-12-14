import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReportsMultiSelectComponent } from './reports-multi-select.component';

describe('ReportsMultiSelectComponent teclado (opt-in) e acessibilidade', () => {
  let fixture: ComponentFixture<ReportsMultiSelectComponent>;
  let cmp: ReportsMultiSelectComponent;
  const key = (key: string) => new KeyboardEvent('keydown', { key });

  beforeEach(() => {
    fixture = TestBed.createComponent(ReportsMultiSelectComponent);
    cmp = fixture.componentInstance;
    fixture.componentRef.setInput('mode', 'single');
    fixture.componentRef.setInput('ariaLabel', 'Inicio');
    fixture.componentRef.setInput('keyboardSelect', true);
    fixture.componentRef.setInput('options', [
      { value: '@hoje', label: 'Hoje' },
      { value: '@ontem', label: 'Ontem' },
    ]);
    fixture.detectChanges();
  });

  it('o gatilho leva o rotulo da variavel no nome acessivel', () => {
    const trigger: HTMLElement = fixture.nativeElement.querySelector('.multi-select__trigger');
    expect(trigger.getAttribute('aria-label')).toBe('Inicio');
    fixture.componentRef.setInput('selectedValue', '@ontem');
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-label')).toBe('Inicio: Ontem');
  });

  it('setas movem o destaque, Enter seleciona e fecha', () => {
    const emitted: string[] = [];
    cmp.selectedValueChange.subscribe((v) => emitted.push(v));
    cmp.onTriggerKeydown(key('ArrowDown'));
    expect(cmp.open).toBe(true);
    cmp.onTriggerKeydown(key('ArrowDown'));
    expect(cmp.highlightedIndex).toBe(1);
    cmp.onTriggerKeydown(key('Enter'));
    expect(emitted).toEqual(['@ontem']);
    expect(cmp.open).toBe(false);
  });

  it('Espaco seleciona o destaque e Escape fecha sem selecionar', () => {
    const emitted: string[] = [];
    cmp.selectedValueChange.subscribe((v) => emitted.push(v));
    cmp.onTriggerKeydown(key('ArrowDown'));
    cmp.onTriggerKeydown(key(' '));
    expect(emitted).toEqual(['@hoje']);
    cmp.onTriggerKeydown(key('ArrowDown'));
    cmp.onTriggerKeydown(key('Escape'));
    expect(cmp.open).toBe(false);
    expect(emitted).toEqual(['@hoje']);
  });
});

describe('ReportsMultiSelectComponent teclado padrao (sem keyboardSelect)', () => {
  const key = (key: string) => new KeyboardEvent('keydown', { key });
  let cmp: ReportsMultiSelectComponent;

  beforeEach(() => {
    const fixture = TestBed.createComponent(ReportsMultiSelectComponent);
    cmp = fixture.componentInstance;
    fixture.componentRef.setInput('options', [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
    ]);
    fixture.detectChanges();
  });

  it('Enter e Espaco no gatilho aberto fecham o painel sem selecionar', () => {
    const emitted: string[][] = [];
    cmp.selectedValuesChange.subscribe((v) => emitted.push(v));
    cmp.onTriggerKeydown(key('ArrowDown'));
    expect(cmp.open).toBe(true);
    cmp.onTriggerKeydown(key('Enter'));
    expect(cmp.open).toBe(false);
    cmp.onTriggerKeydown(key('Enter'));
    cmp.onTriggerKeydown(key(' '));
    expect(cmp.open).toBe(false);
    expect(emitted).toEqual([]);
  });

  it('Enter na busca nao seleciona', () => {
    const emitted: string[][] = [];
    cmp.selectedValuesChange.subscribe((v) => emitted.push(v));
    cmp.openPanel();
    const ev = key('Enter');
    vi.spyOn(ev, 'preventDefault').mockReturnValue(undefined);
    cmp.onSearchKeydown(ev);
    expect(emitted).toEqual([]);
    expect(ev.preventDefault).not.toHaveBeenCalled();
  });
});

describe('ReportsMultiSelectComponent bloqueado (disabled/loading)', () => {
  for (const flag of ['disabled', 'loading'] as const) {
    it(`${flag}: fecha o painel aberto e bloqueia a selecao`, () => {
      const fixture = TestBed.createComponent(ReportsMultiSelectComponent);
      const cmp = fixture.componentInstance;
      fixture.componentRef.setInput('options', [{ value: 'a', label: 'A' }]);
      fixture.componentRef.setInput('keyboardSelect', true);
      fixture.detectChanges();
      const emitted: string[][] = [];
      cmp.selectedValuesChange.subscribe((v) => emitted.push(v));
      cmp.openPanel();
      expect(cmp.open).toBe(true);
      fixture.componentRef.setInput(flag, true);
      fixture.detectChanges();
      expect(cmp.open).toBe(false);
      cmp.toggleOption('a', true);
      cmp.selectAllFiltered();
      cmp.clearSelection();
      cmp.highlightedIndex = 0;
      cmp.onSearchKeydown(new KeyboardEvent('keydown', { key: 'Enter' }));
      cmp.onOptionKeydown(new KeyboardEvent('keydown', { key: 'Enter' }), 0, 'a');
      cmp.toggleOptionByClick('a', new MouseEvent('click'));
      expect(emitted).toEqual([]);
      fixture.componentRef.setInput(flag, false);
      fixture.detectChanges();
      cmp.toggleOption('a', true);
      expect(emitted).toEqual([['a']]);
    });
  }
});
