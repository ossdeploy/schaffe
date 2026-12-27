{{- define "schaffe.labels" -}}
app.kubernetes.io/name: {{ index . 1 }}
app.kubernetes.io/instance: {{ (index . 0).Release.Name }}
{{- end -}}

{{- define "schaffe.containerSecurity" -}}
securityContext:
  runAsNonRoot: true
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities: { drop: [ALL] }
  seccompProfile: { type: RuntimeDefault }
{{- end -}}

{{- define "schaffe.secretEnv" -}}
- name: {{ index . 0 }}
  valueFrom: { secretKeyRef: { name: {{ index . 1 }}, key: {{ index . 2 }} } }
{{- end -}}

{{/* libpq settings of the database owner */}}
{{- define "schaffe.pgEnv" -}}
- { name: PGHOST, value: schaffe-db-rw }
- { name: PGUSER, value: schaffe }
- { name: PGDATABASE, value: schaffe }
{{ include "schaffe.secretEnv" (list "PGPASSWORD" "schaffe-db-app" "password") }}
{{- end -}}
