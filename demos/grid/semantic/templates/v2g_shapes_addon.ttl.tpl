
# -----------------------------------------------------------------------------
# 4. V2G Reverse Discharge Safety Guardrail ({version_id} Online Evolution)
# Enforces SOC >= 20% anti-overdischarge, rated discharge cap, and online status.
# -----------------------------------------------------------------------------
grid:V2GDischargeActionShape a sh:NodeShape ;
    sh:targetClass grid:V2GDischargeEvaluation ;
    rdfs:label "V2G 光储充反向放电安全校验 ({version_id})"@zh ;
    sh:property [
        sh:path grid:hubSocPercent ;
        sh:minInclusive 20.0 ;
        sh:severity sh:Violation ;
        sh:message "v1.1 安全护栏拦截：V2G 充电站当前电池 SOC 低于 20.0% 保护下限，严禁执行反向放电！" ;
    ] ;
    sh:property [
        sh:path grid:exceedsMaxDischarge ;
        sh:hasValue false ;
        sh:severity sh:Violation ;
        sh:message "v1.1 安全护栏拦截：请求反向放电功率超过 V2G 充电站额定最大放电功率。" ;
    ] ;
    sh:property [
        sh:path grid:hubOnline ;
        sh:hasValue true ;
        sh:severity sh:Violation ;
        sh:message "v1.1 安全护栏拦截：目标 V2G 充电站未处于 ONLINE 并网运行状态。" ;
    ] ;
    sh:property [
        sh:path grid:powerFlowConverged ;
        sh:hasValue true ;
        sh:severity sh:Violation ;
        sh:message "pandapower V2G 反向放电潮流预演未收敛，拒绝执行。" ;
    ] .
