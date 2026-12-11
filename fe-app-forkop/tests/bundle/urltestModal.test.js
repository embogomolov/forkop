import { describe, expect, it, vi } from 'vitest';

import { createHarness } from '../lib/luciForm.js';

function openUrlTestModal(values, harnessOptions = {}) {
  const harness = createHarness('forkop', harnessOptions);
  harness.uci.add('forkop', 'section', 'section_probe');
  harness.uci.set('forkop', 'section_probe', 'action', 'connection');
  harness.uci.set('forkop', 'section_probe', 'enabled', '1');
  harness.uci.set('forkop', 'section_probe', 'label', 'Section #1');
  harness.uci.add('forkop', 'urltest', 'ut_probe');
  harness.uci.set('forkop', 'ut_probe', 'section', 'section_probe');
  harness.uci.set('forkop', 'ut_probe', 'name', 'Speed');
  Object.entries(values).forEach(([key, value]) => {
    harness.uci.set('forkop', 'ut_probe', key, value);
  });
  harness.operations.length = 0;

  const map = new harness.form.Map('forkop');
  const grid = map.section(harness.form.GridSection, 'section');
  harness.bundle.createSectionContent(grid);
  const urltestOption = grid.children.find(
    (option) => option.option === 'urltest',
  );
  return { harness, urltestOption };
}

function optionByName(dialog, name) {
  return dialog.map.children
    .flatMap((section) => section.children)
    .find((option) => option.option === name);
}

describe('the URLTest settings modal', () => {
  it.each([
    ['0', 'off'],
    ['false', 'off'],
    ['1', 'all'],
    ['true', 'all'],
    ['dead', 'dead'],
    ['degraded', 'degraded'],
  ])(
    'normalizes legacy interrupt mode %s to %s and saves unchanged with zero diff',
    async (stored, expected) => {
      const { harness, urltestOption } = openUrlTestModal({
        interrupt_exist_connections: stored,
      });

      const dialog = await harness.openDialog(
        urltestOption,
        'section_probe',
        'ut_probe',
      );
      const interruptOption = optionByName(
        dialog,
        'interrupt_exist_connections',
      );
      expect(interruptOption.cfgvalue('settings')).toBe(expected);

      await dialog.save();
      expect(harness.operations).toEqual([]);
      expect(
        harness.uci.get('forkop', 'ut_probe', 'interrupt_exist_connections'),
      ).toBe(stored);
    },
  );

  it('writes the new interrupt mode when changed from a legacy value', async () => {
    const { harness, urltestOption } = openUrlTestModal({
      interrupt_exist_connections: '0',
    });

    const dialog = await harness.openDialog(
      urltestOption,
      'section_probe',
      'ut_probe',
    );
    const interruptOption = optionByName(dialog, 'interrupt_exist_connections');
    interruptOption.formvalue = () => 'degraded';

    await dialog.save();
    expect(
      harness.uci.get('forkop', 'ut_probe', 'interrupt_exist_connections'),
    ).toBe('degraded');
  });

  it('attaches the 4-mode hover tooltip on the interrupt dropdown widget', async () => {
    const { harness, urltestOption } = openUrlTestModal({});
    harness.form.ListValue.prototype.renderWidget = function () {
      return {
        attrs: {},
        setAttribute(name, value) {
          this.attrs[name] = value;
        },
      };
    };

    const dialog = await harness.openDialog(
      urltestOption,
      'section_probe',
      'ut_probe',
    );
    const interruptOption = optionByName(dialog, 'interrupt_exist_connections');
    const node = interruptOption.renderWidget('settings', '0', 'off');

    expect(node.attrs.title).toContain('Never:');
    expect(node.attrs.title).toContain('On failed server:');
    expect(node.attrs.title).toContain(
      'On failed and slow servers (TCP/QUIC):',
    );
    expect(node.attrs.title).toContain('On any switch:');
  });

  it('validates minimum speed by strategy and revalidates when strategy changes', async () => {
    vi.useFakeTimers();
    try {
      const { harness, urltestOption } = openUrlTestModal({
        bandwidth_enabled: '1',
        bandwidth_strategy: 'throughput',
        bandwidth_minimum_mbps: '0',
      });

      const dialog = await harness.openDialog(
        urltestOption,
        'section_probe',
        'ut_probe',
      );
      const strategyOption = optionByName(dialog, 'bandwidth_strategy');
      const minimumMbpsOption = optionByName(dialog, 'bandwidth_minimum_mbps');

      expect(minimumMbpsOption.validate('settings', '0')).toBe(true);

      strategyOption.formvalue = () => 'qualify';
      expect(minimumMbpsOption.validate('settings', '0')).not.toBe(true);
      expect(minimumMbpsOption.validate('settings', '1')).toBe(true);

      const triggerSpy = vi.spyOn(minimumMbpsOption, 'triggerValidation');
      strategyOption.onchange({}, 'settings');
      expect(triggerSpy).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(triggerSpy).toHaveBeenCalledWith('settings');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([false, true])(
    'preserves the visible 50 Mbps floor when a legacy qualify item switches to throughput (dropDefaults=%s)',
    async (dropDefaults) => {
      const { harness, urltestOption } = openUrlTestModal(
        {
          bandwidth_enabled: '1',
          bandwidth_strategy: 'qualify',
        },
        { dropDefaults },
      );

      const unchanged = await harness.openDialog(
        urltestOption,
        'section_probe',
        'ut_probe',
      );
      expect(
        optionByName(unchanged, 'bandwidth_minimum_mbps').cfgvalue('settings'),
      ).toBe('50');
      await unchanged.save();
      expect(harness.operations).toEqual([]);

      const switched = await harness.openDialog(
        urltestOption,
        'section_probe',
        'ut_probe',
      );
      optionByName(switched, 'bandwidth_strategy').formvalue = () =>
        'throughput';
      await switched.save();
      expect(
        harness.uci.get('forkop', 'ut_probe', 'bandwidth_minimum_mbps'),
      ).toBe('50');
    },
  );

  it.each([
    [false, '0'],
    [true, null],
  ])(
    'does not force 50 when switching a legacy qualify item to throughput and explicitly setting 0 (dropDefaults=%s)',
    async (dropDefaults, expectedStored) => {
      const { harness, urltestOption } = openUrlTestModal(
        {
          bandwidth_enabled: '1',
          bandwidth_strategy: 'qualify',
        },
        { dropDefaults },
      );

      const dialog = await harness.openDialog(
        urltestOption,
        'section_probe',
        'ut_probe',
      );
      optionByName(dialog, 'bandwidth_strategy').formvalue = () => 'throughput';
      optionByName(dialog, 'bandwidth_minimum_mbps').formvalue = () => '0';
      await dialog.save();

      expect(
        harness.uci.get('forkop', 'ut_probe', 'bandwidth_minimum_mbps'),
      ).toBe(expectedStored);
    },
  );

  it('keeps selected_check_interval optional on round-trip, writes and clears it, and validates against check_interval', async () => {
    vi.useFakeTimers();
    try {
      const { harness, urltestOption } = openUrlTestModal({
        check_interval: '3m',
      });

      const unchanged = await harness.openDialog(
        urltestOption,
        'section_probe',
        'ut_probe',
      );
      await unchanged.save();
      expect(harness.operations).toEqual([]);
      expect(
        harness.uci.get('forkop', 'ut_probe', 'selected_check_interval'),
      ).toBeNull();

      const dialog = await harness.openDialog(
        urltestOption,
        'section_probe',
        'ut_probe',
      );
      const checkIntervalOption = optionByName(dialog, 'check_interval');
      const selectedOption = optionByName(dialog, 'selected_check_interval');

      expect(selectedOption.validate('settings', '')).toBe(true);
      expect(selectedOption.validate('settings', '   ')).toBe(true);
      expect(selectedOption.validate('settings', '500ms')).toBe(
        'Must be at least 1s',
      );
      expect(selectedOption.validate('settings', '3m')).toBe(
        'Must be shorter than the check interval',
      );
      expect(selectedOption.validate('settings', '15s')).toBe(true);

      const triggerSpy = vi.spyOn(selectedOption, 'triggerValidation');
      checkIntervalOption.onchange({}, 'settings');
      expect(triggerSpy).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(triggerSpy).toHaveBeenCalledWith('settings');

      selectedOption.formvalue = () => '   ';
      await dialog.save();
      expect(harness.operations).toEqual([]);
      expect(
        harness.uci.get('forkop', 'ut_probe', 'selected_check_interval'),
      ).toBeNull();

      const withValue = await harness.openDialog(
        urltestOption,
        'section_probe',
        'ut_probe',
      );
      optionByName(withValue, 'selected_check_interval').formvalue = () =>
        ' 15s ';
      await withValue.save();
      expect(
        harness.uci.get('forkop', 'ut_probe', 'selected_check_interval'),
      ).toBe('15s');

      const clearedWithSpaces = await harness.openDialog(
        urltestOption,
        'section_probe',
        'ut_probe',
      );
      optionByName(clearedWithSpaces, 'selected_check_interval').formvalue =
        () => '   ';
      await clearedWithSpaces.save();
      expect(
        harness.uci.get('forkop', 'ut_probe', 'selected_check_interval'),
      ).toBeNull();

      const resetValue = await harness.openDialog(
        urltestOption,
        'section_probe',
        'ut_probe',
      );
      optionByName(resetValue, 'selected_check_interval').formvalue = () =>
        '15s';
      await resetValue.save();

      const cleared = await harness.openDialog(
        urltestOption,
        'section_probe',
        'ut_probe',
      );
      optionByName(cleared, 'selected_check_interval').formvalue = () => '';
      await cleared.save();
      expect(
        harness.uci.get('forkop', 'ut_probe', 'selected_check_interval'),
      ).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps check_timeout optional on round-trip, writes and clears it, and validates 1s..1m', async () => {
    const { harness, urltestOption } = openUrlTestModal({
      check_interval: '3m',
    });

    const unchanged = await harness.openDialog(
      urltestOption,
      'section_probe',
      'ut_probe',
    );
    await unchanged.save();
    expect(harness.operations).toEqual([]);
    expect(harness.uci.get('forkop', 'ut_probe', 'check_timeout')).toBeNull();

    const dialog = await harness.openDialog(
      urltestOption,
      'section_probe',
      'ut_probe',
    );
    const timeoutOption = optionByName(dialog, 'check_timeout');
    expect(timeoutOption.placeholder).toBe('5s');
    expect(timeoutOption.validate('settings', '')).toBe(true);
    expect(timeoutOption.validate('settings', '   ')).toBe(true);
    expect(timeoutOption.validate('settings', '500ms')).toBe(
      'Must be at least 1s',
    );
    expect(timeoutOption.validate('settings', '61s')).toBe(
      'Must be at most 1m',
    );
    expect(timeoutOption.validate('settings', '60001ms')).toBe(
      'Must be at most 1m',
    );
    expect(timeoutOption.validate('settings', '1s')).toBe(true);
    expect(timeoutOption.validate('settings', '5s')).toBe(true);
    expect(timeoutOption.validate('settings', '1m')).toBe(true);

    timeoutOption.formvalue = () => '   ';
    await dialog.save();
    expect(harness.operations).toEqual([]);
    expect(harness.uci.get('forkop', 'ut_probe', 'check_timeout')).toBeNull();

    const withValue = await harness.openDialog(
      urltestOption,
      'section_probe',
      'ut_probe',
    );
    optionByName(withValue, 'check_timeout').formvalue = () => ' 5s ';
    await withValue.save();
    expect(harness.uci.get('forkop', 'ut_probe', 'check_timeout')).toBe('5s');

    const cleared = await harness.openDialog(
      urltestOption,
      'section_probe',
      'ut_probe',
    );
    optionByName(cleared, 'check_timeout').formvalue = () => '';
    await cleared.save();
    expect(harness.uci.get('forkop', 'ut_probe', 'check_timeout')).toBeNull();
  });
});
