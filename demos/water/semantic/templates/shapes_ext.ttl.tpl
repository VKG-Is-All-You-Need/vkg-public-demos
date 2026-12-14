
# =============================================================================
# Online Schema Evolution SHACL Guardrail ({{ version }}):
# Coupled Stormwater Flooding & Water Main Joint-Defense Rule
# =============================================================================

water:StormwaterDrainFloodGuardShape a sh:NodeShape ;
    sh:targetClass s4watr:StormwaterDrain ;
    sh:severity sh:Violation ;
    sh:property water:StormwaterMaxLevelProp .

water:StormwaterMaxLevelProp a sh:PropertyShape ;
    sh:path water:waterLevelCm ;
    sh:datatype xsd:double ;
    sh:maxExclusive 120.0 ;
    sh:message "SHACL 内涝联防违例 ({{ version }})：排水井监测液位达到或超过 120.0 cm 暴雨内涝警戒红线，需立即启动供排水联防排涝并禁止在周边开展开挖降压作业。"@zh .
