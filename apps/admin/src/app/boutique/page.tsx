'use client';

import { MAISON_CATEGORIES } from '@quintara/domain';
import type { MaisonCategory } from '@quintara/domain';

import { useState } from 'react';
import Link from 'next/link';
import type { StaffDeliveryOption, StaffProduct, UploadedPhoto } from '@quintara/api-client';
import type { PublishStatus } from '@quintara/domain';
import { PhotoUpload, thumb } from '@/components/photo-upload';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { Drawer, DrawerPhoto } from '@/components/drawer';
import { Icon } from '@/components/shell';

const STATUS: Record<PublishStatus, string> = { draft: 'Draft', published: 'On sale', archived: 'Archived' };
const rand = (value: FormDataEntryValue | null) => Math.round(Number(value) * 100);

export default function BoutiquePage() {
  const { api } = useAdmin();
  const orders = useLoad((client) => client.listOrders());
  const [photo, setPhoto] = useState<UploadedPhoto | null>(null);
  const products = useLoad((client) => client.listProducts());
  const delivery = useLoad((client) => client.listDeliveryOptions());
  const { run, pending, error } = useRun();

  function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, f = new FormData(form), text = (key: string) => String(f.get(key) ?? '').trim();
    const stock = text('stock'), memberPrice = text('memberPrice');
    void run(async () => {
      await api.createProduct({
        title: text('title'), maker: text('maker'), category: text('category') as MaisonCategory, subcategory: text('subcategory'), description: text('description'), priceMinor: rand(f.get('price')), currency: 'ZAR',
        memberPriceMinor: memberPrice === '' ? null : rand(memberPrice), membersOnly: f.get('membersOnly') === 'on', imageId: photo?.id ?? null,
        options: text('options').split(',').map((o) => o.trim()).filter(Boolean), stock: stock === '' ? null : Number(stock),
      });
    }, () => { form.reset(); setPhoto(null); products.reload(); });
  }

  return (
    <>
      <div><h1>Maison Quintara</h1><p className="lede">Pieces, prices, stock and photographs set here show in the apps and on the Maison Quintara shop at once.</p><p><a href={process.env.NEXT_PUBLIC_MAISON_URL ?? 'http://localhost:3002'} target="_blank" rel="noopener noreferrer">Open the Maison Quintara shop</a></p></div>
      <Loaded state={orders}>
        {(list) => {
          const open = list.filter((o) => ['paid', 'preparing', 'dispatched'].includes(o.status)).length, toProcess = list.filter((o) => o.status === 'paid').length;
          return (
            <div className="panel" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
              <p>{open === 0 ? 'No orders in progress.' : `${open} order${open === 1 ? '' : 's'} in progress${toProcess ? `, ${toProcess} paid and waiting to be processed` : ''}.`}</p>
              <Link className="btn" href="/orders">Track orders</Link>
            </div>
          );
        }}
      </Loaded>
      <div className="row" style={{ justifyContent: 'space-between' }}><h2>Products</h2><a className="btn" href="#new-product">Add product</a></div>
      <Loaded state={products}>
        {(list) => (
          <div className="scroll"><table>
            <thead><tr><th></th><th>Product</th><th>Price</th><th>Members&rsquo; price</th><th>In stock</th><th>Status</th><th></th></tr></thead>
            <tbody>{list.map((p) => <ProductRow key={p.id} product={p} onChanged={products.reload} />)}</tbody>
          </table></div>
        )}
      </Loaded>
      <h2>Delivery methods</h2>
      <Loaded state={delivery}>
        {(list) => (
          <div className="scroll"><table>
            <thead><tr><th>Method</th><th>Fee (rand)</th><th>Free over (rand)</th><th>Status</th><th></th></tr></thead>
            <tbody>{list.map((d) => <DeliveryRow key={d.id} option={d} onChanged={delivery.reload} />)}</tbody>
          </table></div>
        )}
      </Loaded>
      <NewDelivery onCreated={delivery.reload} />
      <h2 id="new-product">New product</h2>
      <form className="panel" onSubmit={create}>
        <div className="form">
          <label>Title<input name="title" required minLength={2} maxLength={120} /></label>
          <label>Made by<input name="maker" maxLength={120} /></label>
          <Department />
          <label>Public price, in rand<input name="price" type="number" min={1} step="1" required /></label>
          <label>Member price, in rand (optional)<input name="memberPrice" type="number" min={1} step="1" /></label>
          <label>In stock (leave empty if made to order)<input name="stock" type="number" min={0} /></label>
          <label>Options, separated by commas<input name="options" placeholder="Tan, Black" /></label>
        </div>
        <label>Description<input name="description" maxLength={2000} /></label>
        <label className="check"><input name="membersOnly" type="checkbox" /> For members only: hidden from visitors</label>
        {photo ? (
          <div className="row"><img src={thumb(photo.path, 96)} alt="" style={{ width: 96, height: 120, objectFit: 'cover', borderRadius: 4 }} /><span className="muted">Photograph ready, {photo.width.toLocaleString('en-ZA')} × {photo.height.toLocaleString('en-ZA')} px.</span><button type="button" className="link" onClick={() => setPhoto(null)}>Remove</button></div>
        ) : <PhotoUpload frame="portrait" hint="Shown in an arched frame on the shop: portrait framing works best" onUploaded={setPhoto} actionLabel="Use this photograph" />}
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div><button className="btn" disabled={pending}>{pending ? 'Saving' : 'Create draft'}</button></div>
      </form>
    </>
  );
}

function DeliveryRow({ option: d, onChanged }: { option: StaffDeliveryOption; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [fee, setFee] = useState(d.feeMinor / 100);
  const [freeOver, setFreeOver] = useState(d.freeOverMinor === null ? '' : String(d.freeOverMinor / 100));
  const nextFree = freeOver === '' ? null : Math.round(Number(freeOver) * 100);
  const changed = Math.round(fee * 100) !== d.feeMinor || nextFree !== d.freeOverMinor;
  return (
    <tr>
      <td>{d.name}<small>{d.description}</small>{error ? <small className="error" role="alert">{error}</small> : null}</td>
      <td><input type="number" min={0} step="1" aria-label={`Fee for ${d.name}`} value={fee} onChange={(event) => setFee(Number(event.target.value))} style={{ width: 110 }} /></td>
      <td><input type="number" min={1} step="1" aria-label={`Free threshold for ${d.name}`} placeholder="Never" value={freeOver} onChange={(event) => setFreeOver(event.target.value)} style={{ width: 120 }} /></td>
      <td><span className={`chip ${d.isActive ? 'ok' : ''}`}>{d.isActive ? 'Offered' : 'Retired'}</span></td>
      <td className="row">
        <button className="btn" disabled={pending || !changed || fee < 0} onClick={() => run(() => api.updateDeliveryOption(d.id, { feeMinor: Math.round(fee * 100), freeOverMinor: nextFree }), onChanged)}>Save</button>
        <button className="btn ghost" disabled={pending} onClick={() => run(() => api.updateDeliveryOption(d.id, { isActive: !d.isActive }), onChanged)}>{d.isActive ? 'Retire' : 'Offer again'}</button>
      </td>
    </tr>
  );
}

function NewDelivery({ onCreated }: { onCreated: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  return (
    <form className="panel" onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget, f = new FormData(form), text = (key: string) => String(f.get(key) ?? '').trim(), free = text('freeOver');
      void run(() => api.createDeliveryOption({ name: text('name'), description: text('description'), feeMinor: rand(f.get('fee')), freeOverMinor: free === '' ? null : rand(free), currency: 'ZAR' }), () => { form.reset(); onCreated(); });
    }}>
      <div className="form">
        <label>New delivery method<input name="name" required minLength={2} maxLength={80} placeholder="Courier, Cape Town" /></label>
        <label>Fee, in rand<input name="fee" type="number" min={0} step="1" required defaultValue={0} /></label>
        <label>Free for orders over, in rand (optional)<input name="freeOver" type="number" min={1} step="1" /></label>
        <label>What the member is told<input name="description" maxLength={240} /></label>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div><button className="btn ghost" disabled={pending}>Add method</button></div>
    </form>
  );
}

function ProductRow({ product: p, onChanged }: { product: StaffProduct; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [editing, setEditing] = useState(false);
  const money = (minor: number | null) => (minor === null ? 'Same' : `R ${(minor / 100).toLocaleString('en-ZA')}`);
  return (
    <tr className="click" onClick={(event) => { if (!(event.target as HTMLElement).closest('button, a, input, label')) setEditing(true); }}>
      <td>{p.imagePath ? <img className="thumb" src={thumb(p.imagePath, 112)} alt="" /> : <span className="thumb" aria-hidden="true" />}</td>
      <td><b style={{ fontWeight: 500 }}>{p.title}</b><small>{p.category}{p.subcategory ? ` · ${p.subcategory}` : ''}{p.maker ? ` · ${p.maker}` : ''}{p.membersOnly ? ' · Members only' : ''}</small>{error ? <small className="error" role="alert">{error}</small> : null}</td>
      <td>{money(p.priceMinor)}</td>
      <td>{money(p.memberPriceMinor)}</td>
      <td>{p.stock === null ? 'To order' : p.stock}</td>
      <td><span className={`chip ${p.status === 'published' ? 'ok' : p.status === 'draft' ? 'gold' : ''}`}>{STATUS[p.status]}</span></td>
      <td className="row">
        <button className="btn ghost sm" onClick={() => setEditing(true)} aria-label={`Edit ${p.title}`}>Edit</button>
        {p.status !== 'published' ? <button className="btn sm" disabled={pending} onClick={() => run(() => api.updateProduct(p.id, { status: 'published' }), onChanged)}>Put on sale</button> : null}
        {editing ? <ProductDrawer product={p} onClose={() => setEditing(false)} onChanged={onChanged} /> : null}
      </td>
    </tr>
  );
}

/** Editing a piece, in the side panel: its photograph, words, prices and stock, saved together. */
function ProductDrawer({ product: p, onClose, onChanged }: { product: StaffProduct; onClose: () => void; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [photoOpen, setPhotoOpen] = useState<false | 'replace' | 'crop'>(false);
  const formId = `product-${p.id}`;
  return (
    <Drawer kicker={p.maker || p.category} title={p.title} onClose={onClose} footer={<>
      {p.status === 'published'
        ? <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updateProduct(p.id, { status: 'archived' }), () => { onChanged(); onClose(); })}>Take off sale</button>
        : <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updateProduct(p.id, { status: 'published' }), () => { onChanged(); onClose(); })}>Put on sale</button>}
      <span className="sp" />
      <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn" form={formId} disabled={pending}>{pending ? 'Saving' : 'Save changes'}</button>
    </>}>
      <DrawerPhoto path={p.imagePath} label="Product photograph" hint="Shown in an arched frame on the shop: portrait framing works best.">
        <button type="button" className="link" onClick={() => setPhotoOpen(photoOpen === 'replace' ? false : 'replace')}>{photoOpen === 'replace' ? 'Close' : p.imagePath ? 'Replace' : 'Add a photograph'}</button>
        {p.imagePath ? <button type="button" className="link" onClick={() => setPhotoOpen(photoOpen === 'crop' ? false : 'crop')}>{photoOpen === 'crop' ? 'Close' : 'Crop'}</button> : null}
        {p.imagePath ? <button type="button" className="link" disabled={pending} onClick={() => run(() => api.updateProduct(p.id, { imageId: null }), onChanged)}>Remove</button> : null}
      </DrawerPhoto>
      {photoOpen ? (
        <PhotoUpload key={photoOpen} frame="portrait" source={photoOpen === 'crop' ? p.imagePath ?? undefined : undefined} actionLabel={photoOpen === 'crop' ? 'Save the crop' : p.imagePath ? 'Replace photograph' : 'Add photograph'}
          hint={photoOpen === 'crop' ? 'Cropping starts from the photograph now in use. To bring back a part already cut away, upload the original again' : undefined}
          onUploaded={async (photo) => { await api.updateProduct(p.id, { imageId: photo.id }); setPhotoOpen(false); onChanged(); }} />
      ) : null}
      <form id={formId} aria-label={`Edit ${p.title}`} onSubmit={(event) => {
        event.preventDefault();
        const f = new FormData(event.currentTarget), text = (key: string) => String(f.get(key) ?? '').trim();
        const price = Number(f.get('price')), member = text('memberPrice'), stock = text('stock');
        if (!(price > 0)) return;
        void run(() => api.updateProduct(p.id, {
          title: text('title'), maker: text('maker'), category: text('category') as MaisonCategory, subcategory: text('subcategory'), description: text('description'),
          options: text('options').split(',').map((o) => o.trim()).filter(Boolean), membersOnly: f.get('membersOnly') === 'on',
          priceMinor: Math.round(price * 100), memberPriceMinor: member === '' ? null : Math.round(Number(member) * 100), stock: stock === '' ? null : Number(stock),
        }), () => { onChanged(); onClose(); });
      }}>
        <label>Name<input name="title" required minLength={2} maxLength={120} defaultValue={p.title} /></label>
        <div className="f2">
          <label>Maker<input name="maker" maxLength={120} defaultValue={p.maker} /></label>
        </div>
        <div className="f2"><Department category={p.category} subcategory={p.subcategory} /></div>
        <label>Description<textarea name="description" maxLength={2000} rows={3} defaultValue={p.description} /></label>
        <div className="f2">
          <label>Price (R)<input name="price" type="number" min={1} step="1" required defaultValue={p.priceMinor / 100} /></label>
          <label>Members&rsquo; price (R)<input name="memberPrice" type="number" min={1} step="1" placeholder="Same" defaultValue={p.memberPriceMinor === null ? '' : p.memberPriceMinor / 100} /></label>
        </div>
        <div className="f2">
          <label>In stock<input name="stock" type="number" min={0} placeholder="Made to order" defaultValue={p.stock ?? ''} /></label>
          <label>Options, separated by commas<input name="options" defaultValue={p.options.join(', ')} /></label>
        </div>
        <label className="check"><input name="membersOnly" type="checkbox" defaultChecked={p.membersOnly} /> For members only: hidden from visitors</label>
        <p className="note"><Icon name="globe" />Changes sync to the apps and the Maison Quintara website.</p>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}

/** The piece's department in Maison Quintara, and its subcategory (suggested for the department; another may be typed). */
function Department({ category = MAISON_CATEGORIES[0].label, subcategory = '' }: { category?: string; subcategory?: string }) {
  const known = MAISON_CATEGORIES.some((c) => c.label === category);
  const [chosen, setChosen] = useState<string>(known ? category : MAISON_CATEGORIES[0].label);
  const dept = MAISON_CATEGORIES.find((c) => c.label === chosen);
  const listId = `subs-${dept?.key ?? 'x'}`;
  return (
    <>
      <label>Department<select name="category" value={chosen} onChange={(e) => setChosen(e.target.value)}>{MAISON_CATEGORIES.map((c) => <option key={c.key} value={c.label}>{c.label}</option>)}</select>{!known && category ? <small className="muted">Was “{category}”: choose its department.</small> : null}</label>
      <label>Subcategory<input name="subcategory" maxLength={60} defaultValue={subcategory} list={listId} placeholder={dept?.subcategories[0]} /><datalist id={listId}>{dept?.subcategories.map((x) => <option key={x} value={x} />)}</datalist></label>
    </>
  );
}
