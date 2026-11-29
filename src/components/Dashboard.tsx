import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Boxes,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Gauge,
  GripVertical,
  Layers3,
  Plus,
  RotateCcw,
  Settings2,
  Waves,
  X,
} from 'lucide-react';
import { widgetCopy, type Lang } from '../lib/i18n';
import {
  WIDGETS,
  WIDGET_GROUPS,
  WIDGET_KINDS,
  makeWidget,
  DEFAULT_WIDGETS,
  loadWidgets,
  saveWidgets,
  type WidgetConfig,
  type WidgetGroup,
  type WidgetKind,
  type WidgetVariant,
} from '../lib/dashboard';
import WidgetView from './dashboard/WidgetView';
import SelectChip from './dashboard/SelectChip';
import { DISTANCE_UNITS, SPEED_UNITS, type UnitChoice } from '../lib/units';
import type { RoutePoint, Telemetry, TelemetrySample } from '../types';

interface DashboardProps {
  lang: Lang;
  telemetry: Telemetry | null;
  samples: TelemetrySample[];
  route: RoutePoint[];
}

const GROUP_ICONS: Record<WidgetGroup, typeof Gauge> = {
  drive: Gauge,
  imu: Activity,
  motor: Cpu,
  sensor: Waves,
  system: Boxes,
  composite: Layers3,
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export default function Dashboard({ lang, telemetry, samples, route }: DashboardProps) {
  const copy = widgetCopy[lang];
  const [widgets, setWidgets] = useState<WidgetConfig[]>(loadWidgets);
  const [editing, setEditing] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pickedKind, setPickedKind] = useState<WidgetKind | null>(null);
  const [activeGroup, setActiveGroup] = useState<WidgetGroup>(WIDGET_GROUPS[0] ?? 'drive');
  const [dragId, setDragId] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => saveWidgets(widgets), [widgets]);

  const update = (id: string, patch: Partial<WidgetConfig>) =>
    setWidgets(prev => prev.map(item => (item.id === id ? { ...item, ...patch } : item)));

  const addWidget = (kind: WidgetKind, variant: WidgetVariant) => {
    const widget = makeWidget(kind);
    setWidgets(prev => [...prev, { ...widget, variant }]);
    setPickerOpen(false);
    setPickedKind(null);
  };

  const resetLayout = () => {
    setConfirmReset(false);
    setWidgets(DEFAULT_WIDGETS.map(widget => ({ ...widget })));
  };

  const startResize = (event: React.PointerEvent<HTMLButtonElement>, id: string) => {
    event.preventDefault();
    event.stopPropagation();
    const grid = gridRef.current;
    const current = widgets.find(widget => widget.id === id);
    if (!grid || !current) return;

    const styles = getComputedStyle(grid);
    const columns = styles.gridTemplateColumns.split(' ').filter(Boolean);
    const columnWidth = columns.length ? parseFloat(columns[0] ?? '') || 80 : 80;
    const rowHeight = parseFloat(styles.gridAutoRows) || 150;
    const gap = parseFloat(styles.gap) || 12;
    const startX = event.clientX;
    const startY = event.clientY;
    const startSpan = current.span;
    const startHeight = current.height;

    const onMove = (moveEvent: PointerEvent) => {
      const span = clamp(
        startSpan + Math.round((moveEvent.clientX - startX) / (columnWidth + gap)),
        2,
        12
      );
      const height = clamp(
        startHeight + Math.round((moveEvent.clientY - startY) / (rowHeight + gap)),
        1,
        3
      );
      setWidgets(prev =>
        prev.map(item => (item.id === id ? { ...item, span, height } : item))
      );
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const onDrop = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    setWidgets(prev => {
      const source = prev.find(widget => widget.id === dragId);
      if (!source) return prev;
      const without = prev.filter(widget => widget.id !== dragId);
      const index = without.findIndex(widget => widget.id === targetId);
      without.splice(index, 0, source);
      return without;
    });
    setDragId(null);
  };

  const openPicker = () => {
    setPickedKind(null);
    setActiveGroup(WIDGET_GROUPS[0] ?? 'drive');
    setPickerOpen(true);
  };

  return (
    <div className="dashboard">
      <div className="dashboard-toolbar">
        <button
          className={`dash-btn ${editing ? 'active' : ''}`}
          onClick={() => setEditing(value => !value)}
        >
          <span className="dash-btn-icon"><Settings2 size={15} /></span>
          <span>{editing ? copy.done : copy.customize}</span>
        </button>
        {editing && (
          <>
            <button className="dash-btn accent" onClick={openPicker}>
              <span className="dash-btn-icon"><Plus size={15} /></span>
              <span>{copy.addWidget}</span>
            </button>
            <button className="dash-btn" onClick={() => setConfirmReset(true)}>
              <span className="dash-btn-icon"><RotateCcw size={14} /></span>
              <span>{copy.resetLayout}</span>
            </button>
          </>
        )}
      </div>

      {widgets.length === 0 && <div className="dashboard-empty">{copy.empty}</div>}

      <div className="dashboard-grid" ref={gridRef} style={{ gridAutoRows: '150px' }}>
        {widgets.map(config => {
          const definition = WIDGETS[config.kind];
          const supportsAxis = definition.variants.includes(config.variant) && config.variant === 'vector';
          const supportsPort = definition.group === 'motor' && config.port !== undefined;
          return (
            <section
              key={config.id}
              className={`widget-card ${editing ? 'editing' : ''} ${dragId === config.id ? 'dragging' : ''}`}
              style={{ gridColumn: `span ${config.span}`, gridRow: `span ${config.height}` }}
              onDragOver={event => { if (editing) event.preventDefault(); }}
              onDrop={() => onDrop(config.id)}
            >
              <div className="widget-header">
                {editing && (
                  <span
                    className="widget-drag"
                    draggable
                    title={copy.drag}
                    onDragStart={() => setDragId(config.id)}
                    onDragEnd={() => setDragId(null)}
                  >
                    <GripVertical size={14} />
                  </span>
                )}
                <h3>{copy.kinds[config.kind]}</h3>
                {editing && (
                  <div className="widget-controls">
                    <SelectChip
                      value={config.variant}
                      title={copy.variant}
                      options={definition.variants.map(variant => ({
                        value: variant,
                        label: copy.variants[variant] ?? variant,
                      }))}
                      onChange={variant => update(config.id, { variant: variant as WidgetVariant })}
                    />
                    {definition.unitKind && (
                      <SelectChip
                        value={config.unitChoice ?? ''}
                        title={copy.unit}
                        options={(definition.unitKind === 'speed' ? SPEED_UNITS : DISTANCE_UNITS).map(unit => ({
                          value: unit,
                          label: copy.units[unit] ?? unit,
                        }))}
                        onChange={unit => update(config.id, { unitChoice: unit as UnitChoice })}
                      />
                    )}
                    {supportsAxis && (
                      <SelectChip
                        value={config.axis ?? 'x'}
                        title={copy.axis}
                        options={(['x', 'y', 'z'] as const).map(axis => ({
                          value: axis,
                          label: config.kind === 'colorHsv'
                            ? ({ x: 'H', y: 'S', z: 'V' } as const)[axis]
                            : axis.toUpperCase(),
                        }))}
                        onChange={axis => update(config.id, { axis: axis as 'x' | 'y' | 'z' })}
                      />
                    )}
                    {supportsPort && (
                      <SelectChip
                        value={config.port ?? 'all'}
                        title={copy.port}
                        options={[
                          { value: 'all', label: copy.allPorts },
                          ...(['A', 'B', 'C', 'D', 'E', 'F'] as const).map(port => ({
                            value: port,
                            label: port,
                          })),
                        ]}
                        onChange={port => update(config.id, { port: port as WidgetConfig['port'] })}
                      />
                    )}
                    <button
                      className="widget-icon-btn"
                      title={copy.remove}
                      onClick={() => setWidgets(prev => prev.filter(item => item.id !== config.id))}
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}
              </div>
              <div className="widget-body">
                <WidgetView
                  config={config}
                  definition={definition}
                  data={telemetry}
                  samples={samples}
                  route={route}
                  copy={copy}
                />
              </div>
              {editing && (
                <button
                  className="widget-resize"
                  title={copy.resize}
                  onPointerDown={event => startResize(event, config.id)}
                />
              )}
            </section>
          );
        })}
      </div>

      {confirmReset && (
        <div className="modal show" onClick={() => setConfirmReset(false)}>
          <div className="modal-content modal-small" onClick={event => event.stopPropagation()}>
            <div className="modal-header"><h2>{copy.resetConfirm}</h2></div>
            <div className="modal-footer">
              <button className="dash-btn" onClick={() => setConfirmReset(false)}>{copy.cancel}</button>
              <button className="dash-btn danger" onClick={resetLayout}>{copy.confirm}</button>
            </div>
          </div>
        </div>
      )}

      {pickerOpen && (
        <div className="modal show" onClick={() => setPickerOpen(false)}>
          <div className="widget-picker" onClick={event => event.stopPropagation()}>
            <div className="modal-header">
              {pickedKind ? (
                <button className="picker-back" onClick={() => setPickedKind(null)}>
                  <ChevronLeft size={14} /> {copy.addWidget}
                </button>
              ) : (
                <h2>{copy.addWidget}</h2>
              )}
              <button className="widget-icon-btn" onClick={() => setPickerOpen(false)}><X size={16} /></button>
            </div>
            <p className="modal-subtitle">
              {pickedKind ? copy.kinds[pickedKind] : copy.chooseWidget}
            </p>

            {pickedKind ? (
              <div className="variant-grid">
                {WIDGETS[pickedKind].variants.map((variant, index) => (
                  <button
                    key={variant}
                    className={`variant-card ${index === 0 ? 'recommended' : ''}`}
                    onClick={() => addWidget(pickedKind, variant)}
                  >
                    <span className={`variant-preview preview-${variant}`} />
                    <strong>{copy.variants[variant]}</strong>
                    {index === 0 && <small>{copy.groups[WIDGETS[pickedKind].group]}</small>}
                  </button>
                ))}
              </div>
            ) : (
              <div className="picker-body">
                <nav className="picker-tabs">
                  {WIDGET_GROUPS.map(group => {
                    const Icon = GROUP_ICONS[group];
                    return (
                      <button
                        key={group}
                        className={`picker-tab ${activeGroup === group ? 'active' : ''}`}
                        onClick={() => setActiveGroup(group)}
                      >
                        <Icon size={14} />
                        <span>{copy.groups[group]}</span>
                        <small>{WIDGET_KINDS.filter(kind => WIDGETS[kind].group === group).length}</small>
                      </button>
                    );
                  })}
                </nav>
                <div className="picker-catalog">
                  {WIDGET_KINDS.filter(kind => WIDGETS[kind].group === activeGroup).map(kind => {
                    const Icon = GROUP_ICONS[WIDGETS[kind].group];
                    return (
                      <button key={kind} className="metric-card" onClick={() => setPickedKind(kind)}>
                        <span className="metric-icon"><Icon size={17} /></span>
                        <span className="metric-text">
                          <strong>{copy.kinds[kind]}</strong>
                          <small>
                            {WIDGETS[kind].variants.length} {copy.variant.toLowerCase()}
                            {WIDGETS[kind].unit ? ` · ${WIDGETS[kind].unit}` : ''}
                          </small>
                        </span>
                        <ChevronRight size={15} className="metric-next" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
