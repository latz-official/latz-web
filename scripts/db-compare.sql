-- DB 구조 요약 (읽기 전용, SELECT 만). scripts/db-compare.sh 가 dev 와 운영에 같은 것을 돌려 diff 한다.
-- 데이터 행은 읽지 않는다 (회원, 주문 표 내용 없음). 구조와 migration 기록 번호만.
select 'table' k, table_schema||'.'||table_name||' '||string_agg(column_name||':'||data_type||':'||is_nullable||':'||coalesce(column_default,''), ',' order by column_name) v
  from information_schema.columns where table_schema in ('public','private') group by table_schema, table_name
union all
select 'rls', n.nspname||'.'||c.relname||' rls='||c.relrowsecurity||' acl='||coalesce(c.relacl::text,'')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname in ('public','private') and c.relkind in ('r','p','v','m')
union all
select 'func', n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') md5='||md5(pg_get_functiondef(p.oid))||' acl='||coalesce(p.proacl::text,'')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f'
union all
select 'policy', schemaname||'.'||tablename||'.'||policyname||' '||cmd||' '||roles::text||' md5='||md5(coalesce(qual,'')||coalesce(with_check,''))
  from pg_policies where schemaname in ('public','private')
union all
select 'trigger', event_object_schema||'.'||event_object_table||'.'||trigger_name||' '||event_manipulation||' md5='||md5(action_statement)
  from information_schema.triggers where event_object_schema in ('public','private')
union all
select 'index', schemaname||'.'||indexname||' md5='||md5(indexdef) from pg_indexes where schemaname in ('public','private')
union all
select 'constraint', n.nspname||'.'||c.relname||'.'||k.conname||' md5='||md5(pg_get_constraintdef(k.oid))
  from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
 where n.nspname in ('public','private')
union all
select 'event_trigger', evtname||' '||evtevent||' '||evtfoid::regproc::text from pg_event_trigger
union all
select 'migration', unnest(xpath('//v/text()', query_to_xml('select version v from supabase_migrations.schema_migrations', false, false, '')))::text
 where to_regclass('supabase_migrations.schema_migrations') is not null
order by 1, 2;
