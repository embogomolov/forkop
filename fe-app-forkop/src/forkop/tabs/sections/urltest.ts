import {
  FORKOP_UCI_PACKAGE,
  LATENCY_TEST_URL_OPTIONS,
} from '../../../constants';
import { validateUrlField } from '../../../validators/validateUrl';
import {
  childItemNameCheck,
  isExistingChildItem,
  parentSectionIdForItem,
} from '../../cbi/childItems';
import { childPendingSettingsStore } from '../../cbi/itemSettings';
import {
  addDynamicListItem,
  updateDynamicListItemLabel,
} from '../../cbi/listItems';
import { normalizeDynamicListItems } from '../../cbi/listValues';
import { showChildItemSettingsModal } from '../../cbi/modal';
import { message } from '../../../validators/messages';
import {
  addExpectedStatusOption,
  addGroupHealthCheckTailOptions,
} from './healthCheck';
import {
  addServerFilterOptions,
  groupServerFilterDescriptions,
} from './serverFilters';
import {
  nextSectionChildName,
  validateSectionChildListName,
} from './outboundNames';
import { currentOptionValue, optionMapValue } from './subscriptions/model';
import {
  singBoxDurationSeconds,
  validateOptionalSingBoxDuration,
  validateRequiredSingBoxDuration,
} from '../../../validators/validateSingBoxDuration';
import type { Forkop } from '../../types';

export function urlTestInterruptModeOptions(): Array<{
  value: Forkop.UrlTestInterruptMode;
  label: string;
  description: string;
}> {
  return [
    {
      value: 'off',
      label: _('Never'),
      description: _('Never: keep all active connections.'),
    },
    {
      value: 'dead',
      label: _('On failed server'),
      description: _(
        'On failed server: drop TCP, QUIC, and UDP connections on servers that failed health checks.',
      ),
    },
    {
      value: 'degraded',
      label: _('On failed and slow servers (TCP/QUIC)'),
      description: _(
        'On failed and slow servers (TCP/QUIC): drop all connections on failed servers, plus TCP and QUIC on slow servers while keeping non-QUIC UDP calls alive.',
      ),
    },
    {
      value: 'all',
      label: _('On any switch'),
      description: _(
        'On any switch: drop every active group connection on any server change.',
      ),
    },
  ];
}

export function normalizeUrlTestInterruptMode(
  value: unknown,
): Forkop.UrlTestInterruptMode {
  if (value === true) {
    return 'all';
  }
  const normalized = `${value ?? ''}`.trim();
  if (normalized === 'dead' || normalized === 'degraded') {
    return normalized;
  }
  if (normalized === '1' || normalized === 'true' || normalized === 'all') {
    return 'all';
  }
  return 'off';
}

function validateUrlTestTolerance(value: unknown) {
  const normalized = `${value ?? ''}`.trim();
  if (!normalized) {
    return message.required();
  }
  return /^[0-9]+$/.test(normalized) && Number(normalized) <= 10000
    ? true
    : message.wholeNumber(0, 10000);
}

function urlTestSettingsKeys() {
  return [
    'name',
    'check_interval',
    'check_timeout',
    'selected_check_interval',
    'tolerance',
    'testing_url',
    'expected_status',
    'idle_timeout',
    'interrupt_exist_connections',
    'server_filter_mode',
    'include_outbounds',
    'include_regex',
    'exclude_outbounds',
    'exclude_types',
    'exclude_regex',
    'bandwidth_enabled',
    'bandwidth_url',
    'bandwidth_interval',
    'bandwidth_timeout',
    'bandwidth_sample_mib',
    'bandwidth_minimum_mbps',
    'bandwidth_confirmations',
    'bandwidth_strategy',
    'bandwidth_speed_tolerance',
    'bandwidth_adaptive',
    'bandwidth_selected_interval',
  ];
}

export function urlTestChildDefaults() {
  return {
    check_interval: '3m',
    tolerance: '50',
    testing_url: 'https://www.gstatic.com/generate_204',
    expected_status: '*',
    idle_timeout: '30m',
    interrupt_exist_connections: 'off',
    server_filter_mode: 'all',
    bandwidth_enabled: '0',
    bandwidth_url: 'https://proof.ovh.net/files/100Mb.dat',
    bandwidth_interval: '6h',
    bandwidth_timeout: '10s',
    bandwidth_sample_mib: '32',
    bandwidth_minimum_mbps: '0',
    bandwidth_confirmations: '2',
    bandwidth_strategy: 'throughput',
    bandwidth_speed_tolerance: '20',
    bandwidth_adaptive: '0',
    bandwidth_selected_interval: '10m',
  };
}

function defaultUrlTestSettings(name: string) {
  return { name: `${name || ''}`, ...urlTestChildDefaults() };
}

function addUrlTestItemOptions(
  itemSection: CBISection,
  options: Partial<ChildItemDialogContext> = {},
) {
  const parentSectionForItem =
    typeof options.parentSectionId === 'function'
      ? options.parentSectionId
      : parentSectionIdForItem;

  let o = itemSection.option(form.Value, 'name', _('Group name'));
  o.load = function (itemId: string) {
    return optionMapValue(this, itemId, 'name') || '';
  };
  o.validate = childItemNameCheck(options);

  o = itemSection.option(
    form.DynamicList,
    'testing_url',
    _('Check URL'),
    _('Latency measurement for every server'),
  );
  o.default = 'https://www.gstatic.com/generate_204';
  o.cfgvalue = function (itemId: string) {
    return normalizeDynamicListItems(
      optionMapValue(this, itemId, 'testing_url'),
    );
  };
  LATENCY_TEST_URL_OPTIONS.forEach((value: string) => o.value(value));
  o.validate = function (_itemId: string, value: unknown) {
    return validateUrlField(value);
  };

  addExpectedStatusOption(itemSection);

  const checkIntervalOption = itemSection.option(
    form.Value,
    'check_interval',
    _('Check interval'),
    _('How often every server of the group is checked'),
  );
  checkIntervalOption.default = '3m';
  checkIntervalOption.validate = function (_itemId: string, value: unknown) {
    return validateRequiredSingBoxDuration(value);
  };

  const checkTimeoutOption = itemSection.option(
    form.Value,
    'check_timeout',
    _('Check timeout'),
    _('How long to wait for a server to answer'),
  );
  checkTimeoutOption.optional = true;
  checkTimeoutOption.placeholder = '5s';
  checkTimeoutOption.write = function (itemId: string, value: unknown) {
    const trimmed = `${value ?? ''}`.trim();
    if (!trimmed) {
      return this.remove(itemId);
    }
    return form.Value.prototype.write.call(this, itemId, trimmed);
  };
  checkTimeoutOption.validate = function (_itemId: string, value: unknown) {
    const normalized = `${value ?? ''}`.trim();
    if (!normalized) {
      return true;
    }
    const duration = validateOptionalSingBoxDuration(normalized);
    if (duration !== true) {
      return duration;
    }
    const seconds = singBoxDurationSeconds(normalized)!;
    if (seconds < 1) {
      return _('Must be at least 1s');
    }
    if (seconds > 60) {
      return _('Must be at most 1m');
    }
    return true;
  };

  const selectedCheckIntervalOption = itemSection.option(
    form.Value,
    'selected_check_interval',
    _('Active server check interval'),
    _(
      'Optional shorter liveness check for the active server only. Leave empty to disable.',
    ),
  );
  selectedCheckIntervalOption.optional = true;
  selectedCheckIntervalOption.placeholder = _('Disabled');
  selectedCheckIntervalOption.write = function (
    itemId: string,
    value: unknown,
  ) {
    const trimmed = `${value ?? ''}`.trim();
    if (!trimmed) {
      return this.remove(itemId);
    }
    return form.Value.prototype.write.call(this, itemId, trimmed);
  };
  selectedCheckIntervalOption.validate = function (
    itemId: string,
    value: unknown,
  ) {
    const normalized = `${value ?? ''}`.trim();
    if (!normalized) {
      return true;
    }
    const duration = validateOptionalSingBoxDuration(normalized);
    if (duration !== true) {
      return duration;
    }
    const seconds = singBoxDurationSeconds(normalized)!;
    if (seconds < 1) {
      return _('Must be at least 1s');
    }
    const interval = singBoxDurationSeconds(
      currentOptionValue(this, itemId, 'check_interval'),
    );
    return interval != null && seconds >= interval
      ? _('Must be shorter than the check interval')
      : true;
  };
  checkIntervalOption.onchange = (_ev: Event, itemId: string) =>
    window.setTimeout(
      () => selectedCheckIntervalOption.triggerValidation(itemId || 'settings'),
      0,
    );

  o = itemSection.option(
    form.Value,
    'tolerance',
    _('Latency difference'),
    _('Switching threshold in ms at which to move to a faster server'),
  );
  o.default = '50';
  o.validate = function (_itemId: string, value: unknown) {
    return validateUrlTestTolerance(value);
  };

  addGroupHealthCheckTailOptions(itemSection, '30m', 'check_interval', false);

  const interruptOption = itemSection.option(
    form.ListValue,
    'interrupt_exist_connections',
    _('Interrupt connections'),
    _(
      'Controls which active connections are dropped when the group changes server.',
    ),
  );
  const interruptModes = urlTestInterruptModeOptions();
  interruptModes.forEach(({ value, label }) =>
    interruptOption.value(value, label),
  );
  interruptOption.default = 'off';
  interruptOption.rmempty = false;
  interruptOption.load = function (itemId: string) {
    return normalizeUrlTestInterruptMode(
      optionMapValue(this, itemId, 'interrupt_exist_connections'),
    );
  };
  const interruptTooltip = interruptModes
    .map(({ description }) => description)
    .join('\n');
  const renderInterruptWidget = interruptOption.renderWidget;
  if (typeof renderInterruptWidget === 'function') {
    interruptOption.renderWidget = function (
      this: CBIOption,
      sectionId: string,
      optionIndex: string,
      cfgvalue: unknown,
    ) {
      const node = renderInterruptWidget.call(
        this,
        sectionId,
        optionIndex,
        cfgvalue,
      );
      if (node && typeof (node as Element).setAttribute === 'function') {
        (node as Element).setAttribute('title', interruptTooltip);
      }
      return node;
    };
  }

  o = itemSection.option(
    form.Flag,
    'bandwidth_enabled',
    _('Qualify servers by download speed'),
    _(
      'Download tests consume traffic. The selection policy controls speed ranking and latency. Results reset when the core restarts.',
    ),
  );
  o.default = '0';
  o.rmempty = false;

  const strategyOption = itemSection.option(
    form.ListValue,
    'bandwidth_strategy',
    _('Speed selection policy'),
  );
  strategyOption.value('qualify', _('Qualify by speed, choose by latency'));
  strategyOption.value(
    'throughput',
    _('Rank by speed, use latency for similar speeds'),
  );
  strategyOption.default = 'throughput';
  strategyOption.retain = true;
  strategyOption.depends('bandwidth_enabled', '1');

  o = itemSection.option(
    form.Flag,
    'bandwidth_adaptive',
    _('Adaptive speed checks'),
  );
  o.default = '0';
  o.rmempty = false;
  o.retain = true;
  o.depends('bandwidth_enabled', '1');

  o = itemSection.option(form.Value, 'bandwidth_url', _('Download URL'));
  o.default = 'https://proof.ovh.net/files/100Mb.dat';
  o.retain = true;
  o.depends('bandwidth_enabled', '1');
  o.validate = function (_itemId: string, value: unknown) {
    const valid = validateUrlField(value);
    if (valid !== true) return valid;
    return (
      !/^https?:\/\/[^/]*@|#/i.test(`${value}`) ||
      _('Use an HTTP(S) URL without credentials or fragment')
    );
  };

  for (const [key, label, defaultValue] of [
    ['bandwidth_interval', _('Speed test interval'), '6h'],
    ['bandwidth_timeout', _('Speed test timeout'), '10s'],
    ['bandwidth_selected_interval', _('Selected server test interval'), '10m'],
  ]) {
    o = itemSection.option(form.Value, key, label);
    o.default = defaultValue;
    o.retain = true;
    o.depends('bandwidth_enabled', '1');
    o.validate = function (_itemId: string, value: unknown) {
      return validateRequiredSingBoxDuration(value);
    };
  }
  for (const [key, label, defaultValue, maximum] of [
    ['bandwidth_speed_tolerance', _('Similar-speed tolerance (%)'), '20', 100],
    ['bandwidth_sample_mib', _('Download limit per server (MiB)'), '32', 512],
    [
      'bandwidth_confirmations',
      _('Consecutive results before admission or removal'),
      '2',
      10,
    ],
  ] as const) {
    o = itemSection.option(form.Value, key, label);
    o.default = defaultValue;
    o.retain = true;
    o.depends('bandwidth_enabled', '1');
    o.validate = function (_itemId: string, value: unknown) {
      return /^[0-9]+$/.test(`${value}`) &&
        Number(value) >= 1 &&
        Number(value) <= maximum
        ? true
        : message.wholeNumber(1, maximum);
    };
  }

  const minimumMbpsOption = itemSection.option(
    form.Value,
    'bandwidth_minimum_mbps',
    _('Minimum download speed (Mbps)'),
    _(
      '0 disables the minimum speed floor in speed-ranking mode. Requires at least 1 in qualify mode.',
    ),
  );
  minimumMbpsOption.default = '0';
  minimumMbpsOption.retain = true;
  minimumMbpsOption.depends('bandwidth_enabled', '1');
  minimumMbpsOption.validate = function (itemId: string, value: unknown) {
    const minimum =
      currentOptionValue(this, itemId, 'bandwidth_strategy') === 'qualify'
        ? 1
        : 0;
    return /^[0-9]+$/.test(`${value}`) &&
      Number(value) >= minimum &&
      Number(value) <= 100000
      ? true
      : message.wholeNumber(minimum, 100000);
  };
  strategyOption.onchange = (_ev: Event, itemId: string) =>
    window.setTimeout(
      () => minimumMbpsOption.triggerValidation(itemId || 'settings'),
      0,
    );

  addServerFilterOptions(itemSection, parentSectionForItem, {
    groupContext: true,
    modeLabel: _('Server filter'),
    modeDescription: _('Which servers end up in the group'),
    modes: [
      { value: 'all', label: _('All servers') },
      { value: 'exclude', label: _('All except selected') },
      { value: 'include', label: _('Only selected') },
    ],
    ...groupServerFilterDescriptions(),
  });
}

export function showUrlTestSettingsModal(
  _section_id: string,
  itemValue: unknown,
  option: CBIOption,
  widget: CBIWidget,
  itemNode: Element | null,
  context: ChildItemModalContext = {},
) {
  const defaultName = context.adding
    ? nextSectionChildName(_section_id, 'URLTest')
    : '';
  const existingItemId = `${itemValue || ''}`.trim();
  const legacyQualifyFloor =
    isExistingChildItem(_section_id, existingItemId, 'urltest') &&
    uci.get(FORKOP_UCI_PACKAGE, existingItemId, 'bandwidth_strategy') ===
      'qualify' &&
    uci.get(FORKOP_UCI_PACKAGE, existingItemId, 'bandwidth_minimum_mbps') ==
      null;
  return showChildItemSettingsModal(_section_id, itemValue, option, {
    typeName: 'urltest',
    valueOption: 'name',
    keys: urlTestSettingsKeys(),
    itemNode,
    defaults: () => {
      const defaults = defaultUrlTestSettings(defaultName);
      if (legacyQualifyFloor) {
        defaults.bandwidth_minimum_mbps = '50';
      }
      return defaults;
    },
    addOptions: addUrlTestItemOptions,
    validateName: (value: unknown) =>
      validateSectionChildListName(
        _section_id,
        'urltest',
        widget,
        itemNode,
        value,
      ),
    title: (name: string) => {
      const normalized = `${name || ''}`.trim();
      return !normalized || /^urltest-[a-z0-9]+-\d+$/.test(normalized)
        ? _('URLTest settings')
        : _('URLTest: %s').format(normalized);
    },
    afterSave: (
      itemId: string,
      inputValue: unknown,
      settings: ChildSettings,
      existing: boolean,
    ) => {
      const displayName = `${settings.name || inputValue || ''}`.trim();

      if (existing) {
        if (
          legacyQualifyFloor &&
          settings.bandwidth_strategy !== 'qualify' &&
          `${settings.bandwidth_minimum_mbps ?? ''}` === '50'
        ) {
          uci.set(FORKOP_UCI_PACKAGE, itemId, 'bandwidth_minimum_mbps', '50');
        }
        updateDynamicListItemLabel(itemNode, displayName);
        return;
      }

      if (context.adding) {
        addDynamicListItem(widget, displayName, displayName);
      } else {
        updateDynamicListItemLabel(itemNode, displayName);
      }
    },
  });
}

export function validateUrlTestItemsBeforeSave(
  section_id: string,
  values: unknown,
  option: CBIOption,
) {
  const store = childPendingSettingsStore(option, section_id);

  for (const value of normalizeDynamicListItems(values)) {
    const itemId = `${value || ''}`;
    let name = '';

    if (isExistingChildItem(section_id, itemId, 'urltest')) {
      name = `${uci.get(FORKOP_UCI_PACKAGE, itemId, 'name') || ''}`;
    } else if (store[itemId]) {
      name = `${store[itemId].name || ''}`;
    }

    if (!`${name || ''}`.trim()) {
      return message.item(_('URLTest'), message.fixSettings());
    }
  }

  return true;
}
