import { getAgentDutyStatus } from '../../utils/duty';
import React, { useState, useEffect } from 'react';
import { AgentProfile, Task, AllocationWeights, AlgorithmPolicy } from '../../types';
import { MapView } from '../MapView';
import { AllocationModal } from '../AllocationModal';
import { AddAgentModal } from '../AddAgentModal';
import { TechnicianProfileModal } from '../TechnicianProfileModal';
import {
  Users,
  MapPin,
  Clock,
  Plus,
  Sliders,
  CheckCircle2,
  Zap,
  RotateCcw,
  CheckCircle,
  Briefcase,
  Radio,
  XCircle,
} from 'lucide-react';
import { formatDistance, calculateHaversineDistance } from '../../utils/geo';

interface AdminDashboardProps {
  agents: AgentProfile[];
  tasks: Task[];
  weights: AllocationWeights;
  policy?: AlgorithmPolicy;
  onWeightsChange: (weights: AllocationWeights) => void;
  onAssignTask: (taskId: string, agentId: string, score: number, breakdown?: { sSkill: number; sProx: number; sWork: number }) => void;
  onAddAgent: (agent: AgentProfile) => void;
  onUpdateAgent?: (updatedAgent: AgentProfile) => Promise<void> | void;
  onToggleAgentAvailability: (agentId: string) => void;
  onReassignTask: (taskId: string) => void;
  onSimulateGpsMovement?: (agentId: string) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  agents,
  tasks,
  weights,
  policy,
  onWeightsChange,
  onAssignTask,
  onAddAgent,
  onUpdateAgent,
  onToggleAgentAvailability,
  onReassignTask,
  onSimulateGpsMovement,
}) => {
  const [selectedTaskId, setSelectedTaskId] = useState<string | undefined>(tasks[0]?.id);
  const [selectedAgentId, setSelectedAgentId] = useState<string | undefined>(undefined);
  const [allocationModalTask, setAllocationModalTask] = useState<Task | null>(null);
  const [showAddAgentModal, setShowAddAgentModal] = useState(false);
  const [editingAgent, setEditingAgent] = useState<AgentProfile | null>(null);
  const [rightPanelTab, setRightPanelTab] = useState<'tasks' | 'agents'>('tasks');
  const [taskFilterTab, setTaskFilterTab] = useState<'all' | 'unallocated' | 'allocated' | 'completed'>('all');

  useEffect(() => {
    if (!selectedTaskId && tasks.length > 0) {
      setSelectedTaskId(tasks[0].id);
    }
  }, [tasks, selectedTaskId]);

  const pendingTasks = tasks.filter((t) => t.status === 'pending');
  const unallocatedTasks = pendingTasks;
  const activeTasks = tasks.filter((t) => t.status === 'assigned' || t.status === 'in_progress');
  const allocatedTasks = activeTasks;
  const completedTasks = tasks.filter((t) => t.status === 'completed');
  const onDutyAgents = agents.filter((a) => getAgentDutyStatus(a).isDutyActive);
  const offDutyAgents = agents.filter((a) => !getAgentDutyStatus(a).isDutyActive);
  const availableAgents = onDutyAgents;

  return (
    <div className="space-y-6">
      {/* Top Metrics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between shadow-xs">
          <div>
            <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider">
              Pending Orders
            </span>
            <div className="text-2xl font-bold text-slate-900 mt-1">{pendingTasks.length}</div>
            <span className="text-[11px] text-amber-600 font-medium">Awaiting Dispatch</span>
          </div>
          <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between shadow-xs">
          <div>
            <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider">
              On-Duty Technicians
            </span>
            <div className="text-2xl font-bold text-slate-900 mt-1">
              {onDutyAgents.length} <span className="text-xs text-slate-400 font-normal">/ {agents.length}</span>
            </div>
            <span className={`text-[11px] font-medium ${onDutyAgents.length > 0 ? 'text-emerald-600' : 'text-slate-500'}`}>
              {offDutyAgents.length > 0 ? `${offDutyAgents.length} Off-Duty (Shift Ended)` : 'All Technicians On Duty'}
            </span>
          </div>
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between shadow-xs">
          <div>
            <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider">
              In-Progress Jobs
            </span>
            <div className="text-2xl font-bold text-slate-900 mt-1">{activeTasks.length}</div>
            <span className="text-[11px] text-blue-600 font-medium">Active on Site</span>
          </div>
          <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center">
            <Briefcase className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between shadow-xs">
          <div>
            <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider">
              Allocation Parameters
            </span>
            <div className="text-xs font-mono font-bold text-slate-800 mt-1">
              S: {weights.wSkill} | P: {weights.wProximity} | W: {weights.wWorkload}
            </div>
            <span className="text-[11px] text-slate-500 font-medium">Composite Linear Weights</span>
          </div>
          <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 flex items-center justify-center">
            <Sliders className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Main Split Layout: Map & Dispatch Operations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 Columns: Live Interactive Map */}
        <div className="lg:col-span-7 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-blue-600" />
                <span>Nairobi Operational Map</span>
              </h2>
            </div>
            <span className="text-xs text-slate-500">
              Click pins to inspect location details
            </span>
          </div>

          <div className="h-[560px]">
            <MapView
              agents={agents}
              tasks={tasks}
              selectedTaskId={selectedTaskId}
              selectedAgentId={selectedAgentId}
              onSelectTask={(id) => {
                setSelectedTaskId(id);
                setRightPanelTab('tasks');
              }}
              onSelectAgent={(id) => {
                setSelectedAgentId(id);
                setRightPanelTab('agents');
              }}
              onInspectAgent={(id) => {
                setSelectedAgentId(id);
                const target = agents.find((a) => a.id === id);
                if (target) setEditingAgent(target);
              }}
            />
          </div>
        </div>

        {/* Right 5 Columns: Tasks & Agents Management */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-4">
          {/* Header & Tabs */}
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div className="flex gap-1.5">
              <button
                onClick={() => setRightPanelTab('tasks')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                  rightPanelTab === 'tasks'
                    ? 'bg-slate-900 text-white font-bold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Work Orders ({tasks.length})</span>
              </button>

              <button
                onClick={() => setRightPanelTab('agents')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                  rightPanelTab === 'agents'
                    ? 'bg-slate-900 text-white font-bold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Technicians ({agents.length})</span>
              </button>
            </div>

            {rightPanelTab === 'agents' && (
              <button
                onClick={() => setShowAddAgentModal(true)}
                className="px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Agent</span>
              </button>
            )}
          </div>

          {/* Tab 1: Tasks List */}
          {rightPanelTab === 'tasks' && (
            <div className="space-y-3">
              {/* Task Status Filter Segmented Control */}
              <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100/90 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setTaskFilterTab('all')}
                  className={`py-1.5 px-1 rounded-md font-semibold transition text-center flex items-center justify-center gap-1 ${
                    taskFilterTab === 'all'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>All</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-700 font-mono font-bold">
                    {tasks.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setTaskFilterTab('unallocated')}
                  className={`py-1.5 px-1 rounded-md font-semibold transition text-center flex items-center justify-center gap-1 ${
                    taskFilterTab === 'unallocated'
                      ? 'bg-white text-amber-900 shadow-xs border-b-2 border-amber-500 font-bold'
                      : 'text-slate-600 hover:text-amber-800'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
                  <span className="truncate">Unallocated</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 font-mono font-bold">
                    {unallocatedTasks.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setTaskFilterTab('allocated')}
                  className={`py-1.5 px-1 rounded-md font-semibold transition text-center flex items-center justify-center gap-1 ${
                    taskFilterTab === 'allocated'
                      ? 'bg-white text-blue-900 shadow-xs border-b-2 border-blue-500 font-bold'
                      : 'text-slate-600 hover:text-blue-800'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"></span>
                  <span className="truncate">Allocated</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-blue-100 text-blue-800 font-mono font-bold">
                    {allocatedTasks.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setTaskFilterTab('completed')}
                  className={`py-1.5 px-1 rounded-md font-semibold transition text-center flex items-center justify-center gap-1 ${
                    taskFilterTab === 'completed'
                      ? 'bg-white text-emerald-900 shadow-xs border-b-2 border-emerald-500 font-bold'
                      : 'text-slate-600 hover:text-emerald-800'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                  <span className="truncate">Completed</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-800 font-mono font-bold">
                    {completedTasks.length}
                  </span>
                </button>
              </div>

              {/* Tasks List Container */}
              <div className="space-y-3 max-h-[440px] overflow-y-auto pr-1">
                {(() => {
                  const renderCard = (task: Task) => {
                    const isSelected = task.id === selectedTaskId;
                    const assignedAgent = agents.find((a) => a.id === task.assignedAgentId);
                    const isUnallocated = task.status === 'pending';
                    const isAllocated = task.status === 'assigned' || task.status === 'in_progress';
                    const isCompleted = task.status === 'completed';
                    const isCancelled = task.status === 'cancelled';

                    return (
                      <div
                        key={task.id}
                        onClick={() => setSelectedTaskId(task.id)}
                        className={`p-3.5 rounded-lg border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50/70 border-blue-400 shadow-xs ring-1 ring-blue-400'
                            : isUnallocated
                            ? 'bg-amber-50/20 border-slate-200 hover:bg-amber-50/40'
                            : isAllocated
                            ? 'bg-blue-50/20 border-slate-200 hover:bg-blue-50/40'
                            : isCancelled
                            ? 'bg-slate-100/70 border-slate-200 opacity-80'
                            : 'bg-slate-50/60 border-slate-200 hover:bg-slate-100/80'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-[10px] px-2 py-0.2 rounded font-semibold uppercase ${
                                  task.priority === 'critical'
                                    ? 'bg-red-100 text-red-700'
                                    : task.priority === 'high'
                                    ? 'bg-orange-100 text-orange-700'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {task.priority}
                              </span>

                              {/* Categorized Status Badge */}
                              {isUnallocated && (
                                <span className="text-[10px] px-2 py-0.2 rounded-full font-bold uppercase bg-amber-100 text-amber-800 border border-amber-300">
                                  Unallocated
                                </span>
                              )}
                              {isAllocated && (
                                <span className="text-[10px] px-2 py-0.2 rounded-full font-bold uppercase bg-blue-100 text-blue-800 border border-blue-300">
                                  {task.status === 'in_progress' ? 'In Progress' : 'Allocated (Pending)'}
                                </span>
                              )}
                              {isCompleted && (
                                <span className="text-[10px] px-2 py-0.2 rounded-full font-bold uppercase bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                  Completed
                                </span>
                              )}
                              {isCancelled && (
                                <span className="text-[10px] px-2 py-0.2 rounded-full font-bold uppercase bg-slate-200 text-slate-600 border border-slate-300 flex items-center gap-1">
                                  <XCircle className="w-3 h-3 text-slate-500" />
                                  Cancelled
                                </span>
                              )}
                            </div>

                            <h4 className="text-xs font-bold text-slate-900 mt-1.5 leading-snug">
                              {task.title}
                            </h4>
                          </div>
                        </div>

                        <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">{task.description}</p>

                        <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-200/80">
                          <div className="flex items-center gap-1 text-slate-600 font-medium truncate max-w-[170px]">
                            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate" title={task.location.addressName}>
                              {task.location.addressName}
                            </span>
                          </div>

                          {isUnallocated ? (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setAllocationModalTask(task);
                              }}
                              className="px-3 py-1 rounded-md text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1 transition shadow-xs shrink-0"
                            >
                              <Zap className="w-3.5 h-3.5" />
                              <span>Allocate Task</span>
                            </button>
                          ) : isAllocated ? (
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[11px] text-blue-700 font-medium truncate max-w-[130px]" title={assignedAgent?.name}>
                                Assigned: <strong>{assignedAgent?.name || 'Agent'}</strong>
                              </span>
                              <button
                                title="Reassign Work Order"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onReassignTask(task.id);
                                }}
                                className="p-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-700 transition"
                              >
                                <RotateCcw className="w-3 h-3" />
                              </button>
                            </div>
                          ) : isCancelled ? (
                            <div className="flex items-center gap-1 text-[11px] text-slate-500 font-medium shrink-0">
                              <XCircle className="w-3.5 h-3.5 text-slate-400" />
                              <span>Cancelled</span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1 text-[11px] text-emerald-700 font-medium shrink-0">
                              <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                              <span className="truncate max-w-[150px]" title={assignedAgent?.name}>
                                Resolved: <strong>{assignedAgent?.name || 'Completed'}</strong>
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  };

                  if (taskFilterTab === 'unallocated') {
                    return unallocatedTasks.length === 0 ? (
                      <div className="p-6 text-center text-slate-500 text-xs border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
                        🎉 All work orders have been allocated! No pending orders.
                      </div>
                    ) : (
                      unallocatedTasks.map(renderCard)
                    );
                  }

                  if (taskFilterTab === 'allocated') {
                    return allocatedTasks.length === 0 ? (
                      <div className="p-6 text-center text-slate-500 text-xs border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
                        No work orders currently allocated or in progress.
                      </div>
                    ) : (
                      allocatedTasks.map(renderCard)
                    );
                  }

                  if (taskFilterTab === 'completed') {
                    return completedTasks.length === 0 ? (
                      <div className="p-6 text-center text-slate-500 text-xs border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
                        No work orders marked as completed yet.
                      </div>
                    ) : (
                      completedTasks.map(renderCard)
                    );
                  }

                  // Default 'all' tab: Grouped presentation
                  return (
                    <div className="space-y-4">
                      {/* Section 1: Unallocated */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs font-bold text-amber-900 bg-amber-50/80 px-2.5 py-1 rounded-md border border-amber-200">
                          <span className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                            Unallocated Work Orders
                          </span>
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 bg-amber-200/80 rounded-full">
                            {unallocatedTasks.length}
                          </span>
                        </div>
                        {unallocatedTasks.length === 0 ? (
                          <div className="p-3 text-center text-slate-400 text-xs border border-dashed border-slate-200 rounded-md">
                            No unallocated work orders.
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {unallocatedTasks.map(renderCard)}
                          </div>
                        )}
                      </div>

                      {/* Section 2: Allocated / Pending */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs font-bold text-blue-900 bg-blue-50/80 px-2.5 py-1 rounded-md border border-blue-200">
                          <span className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                            Allocated & In-Progress
                          </span>
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 bg-blue-200/80 rounded-full">
                            {allocatedTasks.length}
                          </span>
                        </div>
                        {allocatedTasks.length === 0 ? (
                          <div className="p-3 text-center text-slate-400 text-xs border border-dashed border-slate-200 rounded-md">
                            No active allocated tasks.
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {allocatedTasks.map(renderCard)}
                          </div>
                        )}
                      </div>

                      {/* Section 3: Completed */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs font-bold text-emerald-900 bg-emerald-50/80 px-2.5 py-1 rounded-md border border-emerald-200">
                          <span className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                            Completed Work Orders
                          </span>
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 bg-emerald-200/80 rounded-full">
                            {completedTasks.length}
                          </span>
                        </div>
                        {completedTasks.length === 0 ? (
                          <div className="p-3 text-center text-slate-400 text-xs border border-dashed border-slate-200 rounded-md">
                            No completed work orders yet.
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {completedTasks.map(renderCard)}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Tab 2: Agents List */}
          {rightPanelTab === 'agents' && (
            <div className="space-y-3 max-h-[480px] overflow-y-auto pr-1">
              {agents.map((agent) => {
                const isSelected = agent.id === selectedAgentId;

                return (
                  <div
                    key={agent.id}
                    onClick={() => setSelectedAgentId(agent.id)}
                    className={`p-3.5 rounded-lg border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/60 border-blue-400 shadow-xs ring-1 ring-blue-400'
                        : 'bg-slate-50/60 border-slate-200 hover:bg-slate-100/80'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        <img
                          src={agent.avatarUrl}
                          alt={agent.name}
                          className="w-9 h-9 rounded-full object-cover border border-slate-300"
                        />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs text-slate-900">{agent.name}</span>
                            {(() => {
                              const duty = getAgentDutyStatus(agent);
                              return (
                                <span
                                  className={`text-[9px] px-2 py-0.5 rounded font-bold uppercase border ${duty.badgeClass}`}
                                >
                                  {duty.label}
                                </span>
                              );
                            })()}
                          </div>
                          <p className="text-[11px] text-slate-600">{agent.title}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {onSimulateGpsMovement && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedAgentId(agent.id);
                              onSimulateGpsMovement(agent.id);
                            }}
                            className="text-[10px] text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded font-semibold flex items-center gap-1 shadow-2xs transition"
                            title="Simulate GPS movement and update position"
                          >
                            <Radio className="w-2.5 h-2.5 text-emerald-600 animate-pulse" />
                            <span>Ping GPS</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedAgentId(agent.id);
                            setEditingAgent(agent);
                          }}
                          className="text-[10px] text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2 py-0.5 rounded font-semibold transition"
                        >
                          Edit Profile
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleAgentAvailability(agent.id);
                          }}
                          className="text-[10px] text-slate-500 hover:text-slate-800 hover:underline font-medium"
                        >
                          Status
                        </button>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-1">
                      {agent.skills.slice(0, 3).map((skill, idx) => (
                        <span
                          key={idx}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-white text-slate-600 border border-slate-200 font-medium"
                        >
                          {skill}
                        </span>
                      ))}
                      {agent.skills.length > 3 && (
                        <span className="text-[10px] text-slate-500">
                          +{agent.skills.length - 3} more
                        </span>
                      )}
                    </div>

                    {/* Physical Location Badge (Full width, clear address name) */}
                    <div className="mt-2.5 pt-2 border-t border-slate-200/80">
                      <div className="flex items-start gap-1.5 bg-slate-50/90 border border-slate-200/70 p-2 rounded-md text-xs text-slate-800">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span className="font-semibold leading-snug break-words">
                          {agent.currentLocation.addressName || 'Nairobi Metro'}
                        </span>
                      </div>
                    </div>

                    {/* Active & Completed Stats */}
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 font-medium px-0.5">
                      <span className="flex items-center gap-1">
                        Active Tasks: <strong className="text-blue-700">{agent.activeTaskCount}</strong>
                      </span>
                      <span className="text-slate-300">•</span>
                      <span className="flex items-center gap-1">
                        Completed: <strong className="text-emerald-700">{agent.completedTasksCount}</strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Allocation Modal Popup */}
      {allocationModalTask && (
        <AllocationModal
          task={allocationModalTask}
          agents={agents}
          weights={weights}
          policy={policy}
          onWeightsChange={onWeightsChange}
          onAssign={(taskId, agentId, score, breakdown) => {
            onAssignTask(taskId, agentId, score, breakdown);
            setAllocationModalTask(null);
          }}
          onClose={() => setAllocationModalTask(null)}
        />
      )}

      {/* Add Agent Modal Popup */}
      {showAddAgentModal && (
        <AddAgentModal
          onAddAgent={(newAgent) => {
            onAddAgent(newAgent);
            setShowAddAgentModal(false);
          }}
          onClose={() => setShowAddAgentModal(false)}
        />
      )}

      {/* Technician Full Profile Inspector & Edit Modal */}
      {editingAgent && (
        <TechnicianProfileModal
          agent={editingAgent}
          onUpdateAgent={async (updated) => {
            if (onUpdateAgent) {
              await onUpdateAgent(updated);
            }
            setEditingAgent(updated);
          }}
          onClose={() => setEditingAgent(null)}
          onPingGps={onSimulateGpsMovement}
        />
      )}
    </div>
  );
};
