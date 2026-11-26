import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import toast from 'react-hot-toast';

// Admin Panel → Announcement Bar
// Controls the gradient strip at the very top of the storefront (above the logo /
// search bar): show or hide it, edit / add / remove / reorder the messages, link
// each message somewhere, and tweak the animation, icon and colors.
// Uses the same key-value Settings store as the About Page (all keys start with
// "announce_"), so no new API routes are needed.

const ICON_PRESETS = [
  { value: 'bi-stars', label: 'Sparkles' },
  { value: 'bi-megaphone', label: 'Megaphone' },
  { value: 'bi-gift', label: 'Gift' },
  { value: 'bi-tag', label: 'Price tag' },
  { value: 'bi-percent', label: 'Percent' },
  { value: 'bi-truck', label: 'Delivery truck' },
  { value: 'bi-bell', label: 'Bell' },
  { value: 'bi-lightning-charge', label: 'Lightning' },
  { value: 'bi-fire', label: 'Fire' },
  { value: 'bi-heart', label: 'Heart' },
];

const Toggle = ({ checked, onChange, label }) => (
  <label className="toggle">
    <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
    <span className="toggle-slider"></span>
    <span style={{ fontSize: 13 }}>{label}</span>
  </label>
);

const isOff = (v) => v === false || v === 'false' || v === 0 || v === '0';
const isOn = (v) => v === true || v === 'true' || v === 1 || v === '1';

export default function AnnouncementBarPage() {
  const [settings, setSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/settings')
      .then(r => setSettings(r.data.data))
      .catch(() => toast.error('Failed to load Announcement Bar settings'))
      .finally(() => setLoading(false));
  }, []);

  const set = (key, val) => setSettings(s => ({ ...s, [key]: val }));

  const enabled = !isOff(settings.announce_enabled);
  const scroll = !isOff(settings.announce_scroll);
  const showIcon = !isOff(settings.announce_show_icon);
  const uppercase = !isOff(settings.announce_uppercase);
  const useBrand = !isOff(settings.announce_use_brand_colors);
  const pauseOnHover = isOn(settings.announce_pause_on_hover);

  const items = Array.isArray(settings.announce_items) ? settings.announce_items : [];
  const setItems = (next) => set('announce_items', next);
  const updateItem = (idx, field, value) => setItems(items.map((it, i) => i === idx ? { ...it, [field]: value } : it));
  const addItem = () => setItems([...items, { text: '', link: '' }]);
  const removeItem = (idx) => setItems(items.filter((_, i) => i !== idx));
  const moveItem = (idx, dir) => {
    const to = idx + dir;
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    [next[idx], next[to]] = [next[to], next[idx]];
    setItems(next);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {};
      Object.keys(settings).filter(k => k.startsWith('announce_')).forEach(k => { payload[k] = settings[k]; });
      // Don't save empty message rows
      payload.announce_items = (Array.isArray(payload.announce_items) ? payload.announce_items : [])
        .map(it => ({ text: (it.text || '').trim(), link: (it.link || '').trim() }))
        .filter(it => it.text);
      payload.announce_speed = Math.max(3, Number(payload.announce_speed) || 20);
      payload.announce_font_size = Math.min(30, Math.max(9, Number(payload.announce_font_size) || 13));
      await api.put('/settings', payload);
      setSettings(s => ({ ...s, ...payload }));
      toast.success('Announcement Bar saved!');
    } catch {
      toast.error('Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 60 }}>
        <div style={{ width: 40, height: 40, border: '3px solid #EF2853', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto' }}></div>
      </div>
    );
  }

  // ---- live preview ----
  const brandStart = settings.primary_color || '#EF2853';
  const brandEnd = settings.secondary_color || '#FFA31A';
  const previewBg = useBrand
    ? `linear-gradient(90deg, ${brandStart} 0%, ${brandEnd} 100%)`
    : `linear-gradient(90deg, ${settings.announce_bg_start || '#EF2853'} 0%, ${settings.announce_bg_end || '#FFA31A'} 100%)`;
  const previewColor = useBrand ? '#fff' : (settings.announce_text_color || '#ffffff');
  const previewItems = items.filter(it => (it.text || '').trim());
  const sep = settings.announce_separator === undefined || settings.announce_separator === null ? '•' : String(settings.announce_separator);
  const iconValue = settings.announce_icon || 'bi-stars';
  const iconOptions = ICON_PRESETS.some(p => p.value === iconValue)
    ? ICON_PRESETS
    : [...ICON_PRESETS, { value: iconValue, label: `Custom (${iconValue})` }];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>Announcement Bar</h1>
          <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>The scrolling strip at the very top of the storefront</div>
        </div>
        <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
          <i className={`bi ${saving ? 'bi-hourglass' : 'bi-check-lg'}`}></i> {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>

      {/* Preview */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-body">
          <h3 style={{ fontWeight: 700, marginBottom: 12, fontSize: 16 }}>Preview</h3>
          {enabled && previewItems.length > 0 ? (
            <div style={{
              background: previewBg, color: previewColor, borderRadius: 8, padding: '9px 16px',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
              fontSize: Math.min(30, Math.max(9, Number(settings.announce_font_size) || 13)), fontWeight: 500,
              textTransform: uppercase ? 'uppercase' : 'none', letterSpacing: '.03em', textAlign: 'center',
              overflow: 'hidden', flexWrap: 'wrap',
            }}>
              {showIcon && <i className={`bi ${iconValue}`} style={{ fontSize: 12 }}></i>}
              <span>
                {previewItems.map((it, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && <span style={{ margin: '0 22px' }}>{sep}</span>}
                    {it.text}
                  </React.Fragment>
                ))}
              </span>
            </div>
          ) : (
            <div style={{ border: '1.5px dashed var(--border)', borderRadius: 8, padding: 14, textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>
              {!enabled ? 'The announcement bar is hidden on the storefront.' : 'Add at least one message to show the bar.'}
            </div>
          )}
          <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10, marginBottom: 0 }}>
            Static preview. On the storefront {scroll ? 'the messages scroll continuously' : 'the messages are shown centered without scrolling'}.
          </p>
        </div>
      </div>

      {/* Visibility */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-body">
          <h3 style={{ fontWeight: 700, marginBottom: 4, fontSize: 16 }}>Visibility</h3>
          <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 16 }}>Turn this off to remove the bar from the storefront completely. Your messages are kept so you can turn it back on any time.</p>
          <Toggle checked={enabled} onChange={v => set('announce_enabled', v)} label={enabled ? 'Announcement bar is visible' : 'Announcement bar is hidden'} />
        </div>
      </div>

      {/* Messages */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-body">
          <h3 style={{ fontWeight: 700, marginBottom: 4, fontSize: 16 }}>Messages</h3>
          <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 16 }}>
            Each message shows in order, separated by the separator below. Link is optional — use a store path like <code>/shop</code> or a full <code>https://…</code> URL to make the message clickable.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {items.length === 0 && (
              <div style={{ fontSize: 13, color: 'var(--muted)' }}>No messages yet. Click “Add Message”.</div>
            )}
            {items.map((it, idx) => (
              <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input className="form-control" style={{ flex: '2 1 260px', width: 'auto' }} placeholder="Rakhi Sale is Live!" value={it.text || ''} onChange={e => updateItem(idx, 'text', e.target.value)} />
                <input className="form-control" style={{ flex: '1 1 180px', width: 'auto' }} placeholder="Link (optional) e.g. /shop" value={it.link || ''} onChange={e => updateItem(idx, 'link', e.target.value)} />
                <button type="button" className="btn btn-outline btn-sm btn-icon" title="Move up" disabled={idx === 0} onClick={() => moveItem(idx, -1)}><i className="bi bi-arrow-up"></i></button>
                <button type="button" className="btn btn-outline btn-sm btn-icon" title="Move down" disabled={idx === items.length - 1} onClick={() => moveItem(idx, 1)}><i className="bi bi-arrow-down"></i></button>
                <button type="button" className="btn btn-outline btn-sm btn-icon" title="Remove" style={{ color: '#d33' }} onClick={() => removeItem(idx)}><i className="bi bi-trash"></i></button>
              </div>
            ))}
            <button type="button" className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={addItem}>
              <i className="bi bi-plus-lg"></i> Add Message
            </button>
          </div>
        </div>
      </div>

      {/* Appearance */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-body">
          <h3 style={{ fontWeight: 700, marginBottom: 20, fontSize: 16 }}>Appearance & Behavior</h3>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, marginBottom: 20 }}>
            <Toggle checked={scroll} onChange={v => set('announce_scroll', v)} label="Scrolling animation" />
            <Toggle checked={pauseOnHover} onChange={v => set('announce_pause_on_hover', v)} label="Pause scroll on hover" />
            <Toggle checked={showIcon} onChange={v => set('announce_show_icon', v)} label="Show icon" />
            <Toggle checked={uppercase} onChange={v => set('announce_uppercase', v)} label="Uppercase text" />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px,1fr))', gap: 16 }}>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label">Icon</label>
              <select className="form-control" value={iconValue} onChange={e => set('announce_icon', e.target.value)} disabled={!showIcon}>
                {iconOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label">Separator between messages</label>
              <input className="form-control" maxLength={5} value={settings.announce_separator ?? '•'} onChange={e => set('announce_separator', e.target.value)} placeholder="•" />
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label">Scroll duration (seconds per loop)</label>
              <input className="form-control" type="number" min={3} max={120} value={settings.announce_speed ?? 20} onChange={e => set('announce_speed', e.target.value)} disabled={!scroll} />
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>Higher = slower</div>
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label">Font size (px)</label>
              <input className="form-control" type="number" min={9} max={30} value={settings.announce_font_size ?? 13} onChange={e => set('announce_font_size', e.target.value)} />
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>Shown 2px smaller on small phones</div>
            </div>
          </div>
        </div>
      </div>

      {/* Colors */}
      <div className="card">
        <div className="card-body">
          <h3 style={{ fontWeight: 700, marginBottom: 4, fontSize: 16 }}>Colors</h3>
          <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 16 }}>By default the bar uses the site's brand gradient (Settings → Branding colors) with white text.</p>
          <div style={{ marginBottom: 16 }}>
            <Toggle checked={useBrand} onChange={v => set('announce_use_brand_colors', v)} label="Use brand gradient" />
          </div>
          {!useBrand && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px,1fr))', gap: 16 }}>
              {[
                ['announce_bg_start', 'Background start', '#EF2853'],
                ['announce_bg_end', 'Background end', '#FFA31A'],
                ['announce_text_color', 'Text color', '#ffffff'],
              ].map(([key, label, fallback]) => (
                <div className="form-group" style={{ margin: 0 }} key={key}>
                  <label className="form-label">{label}</label>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <input type="color" value={settings[key] || fallback} onChange={e => set(key, e.target.value)} style={{ height: 40, width: 60, borderRadius: 8, border: '1.5px solid var(--border)', cursor: 'pointer' }} />
                    <input className="form-control" value={settings[key] || ''} onChange={e => set(key, e.target.value)} style={{ maxWidth: 120 }} placeholder={fallback} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}