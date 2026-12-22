-- GLM: SASISHO LA RUHUSA (endesha mara moja kwenye Supabase > SQL Editor > Run)
-- Linalinda ruhusa za wafanyakazi (glm.perms) na mipangilio (glm.settings) zisibadilishwe na muuzaji/msimamizi.
drop policy if exists records_insert on public.glm_records;
drop policy if exists records_update on public.glm_records;
create policy records_insert on public.glm_records for insert to authenticated
  with check (public.glm_role() is not null
              and (collection not in ('glm.staff','glm.perms','glm.settings') or public.glm_is_admin())
              and (not deleted or public.glm_role() in ('admin','manager')));
create policy records_update on public.glm_records for update to authenticated
  using (public.glm_role() is not null
         and (collection not in ('glm.staff','glm.perms','glm.settings') or public.glm_is_admin()))
  with check (public.glm_role() is not null
              and (collection not in ('glm.staff','glm.perms','glm.settings') or public.glm_is_admin())
              and (not deleted or public.glm_role() in ('admin','manager')));
