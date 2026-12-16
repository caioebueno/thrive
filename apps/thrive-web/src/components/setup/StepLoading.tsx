import a from "../auth/auth.module.css";
import s from "./setup.module.css";

/**
 * Shown while a setup screen loads its data, instead of an empty column.
 * Same spacing as the forms, so the real screen replaces it without a jump.
 * Pass the title and lead when the screen's are known ahead.
 */
export function StepLoading({ title, lead }: { title?: string; lead?: string }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading">
      {title ? <h1 className={`serif ${a.title}`}>{title}</h1> : <div className={`${s.skel} ${s.skelTitle}`} />}
      {lead ? <p className={a.lead}>{lead}</p> : <div className={`${s.skel} ${s.skelLead}`} />}
      <div className={a.fields}>
        <div className={`${s.skel} ${s.skelField}`} />
        <div className={`${s.skel} ${s.skelButton}`} />
      </div>
    </div>
  );
}
