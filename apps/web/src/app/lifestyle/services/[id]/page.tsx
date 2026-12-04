'use client';

/** A service in the directory: who they are, where, what they offer, who to ask for (members), packages and a request to book. */
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useResource, useSession } from '@quintara/app-core';
import { ServiceItem } from '@/components/lifestyle-services';
import { ResourceView } from '@/components/states';
import { Gallery } from '@/components/media';
import { ItemImage } from '@/components/scene';
import { sceneFor } from '@quintara/design-tokens';
import { useSection } from '@/components/section-copy';
import { Story } from '@/components/story';

export default function ServicePage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useSession();
  const intro = useSection('services');
  const service = useResource((api) => api.getLifestyleService(id), [id, Boolean(session)]);
  return (
    <>
      <ResourceView resource={service}>
        {(x) => (
          <>
            <section className="dhero bleed top-hero">
              <ItemImage photos={x.photos} scene={sceneFor(`${x.category} ${x.name}`, x.id)} eager sizes="100vw" />
              <div className="zone-inner">
                <div className="row"><span className="tag">Service</span><span className="tag">{x.category}</span>{x.area ? <span className="tag">{x.area}</span> : null}</div>
                <h1>{x.name}</h1>
                {x.summary ? <p className="lede">{x.summary}</p> : null}
              </div>
              {x.photos?.[0]?.credit ? <small className="cover-credit">Photograph: {x.photos[0].credit}</small> : null}
            </section>
            <div className="dgrid">
              <div>
                <div className="backrow"><Link href="/lifestyle" className="backlink"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M15 5l-7 7 7 7" /></svg>The directory</Link></div>
                {x.description ? <Story text={x.description} /> : null}
                <Gallery photos={x.photos} />
                <h3>Packages</h3>
                <p className="muted" style={{ margin: '0.6rem 0 0' }}>{intro.description}</p>
                <ServiceItem service={x} isMember={Boolean(session)} onRequested={service.reload} detail />
              </div>
              <aside className="bookcard">
                <dl>
                  <dt>Category</dt><dd>{x.category}</dd>
                  {x.address || x.area ? <><dt>Location</dt><dd>{x.address || x.area}</dd></> : null}
                  {x.offer ? <><dt>They offer</dt><dd>{x.offer}</dd></> : null}
                  {x.contactName ? <><dt>Focal point</dt><dd>{x.contactName}</dd></> : null}
                  {x.contactEmail ? <><dt>Email</dt><dd><a href={`mailto:${x.contactEmail}`}>{x.contactEmail}</a></dd></> : null}
                  {x.contactPhone ? <><dt>Contact</dt><dd><a href={`tel:${x.contactPhone.replace(/[^0-9+]/g, '')}`}>{x.contactPhone}</a></dd></> : null}
                  {x.website ? <><dt>Website</dt><dd><a href={x.website} target="_blank" rel="noopener noreferrer">{new URL(x.website).hostname}</a></dd></> : null}
                </dl>
                <p className="muted" style={{ fontSize: '0.9rem' }}>{session ? 'Requests go to the Quintara concierge desk, who arrange it with the provider.' : 'Members also see who to ask for and how to reach them.'}</p>
              </aside>
            </div>
          </>
        )}
      </ResourceView>
    </>
  );
}
