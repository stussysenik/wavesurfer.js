const std = @import("std");

const allocator = std.heap.wasm_allocator;

pub export fn alloc(size: usize) usize {
    const buffer = allocator.alloc(u8, size) catch return 0;
    return @intFromPtr(buffer.ptr);
}

pub export fn free(ptr_num: usize, size: usize) void {
    if (ptr_num == 0 or size == 0) return;

    const ptr: [*]u8 = @ptrFromInt(ptr_num);
    allocator.free(ptr[0..size]);
}

pub export fn reduce_range(
    samples_ptr_num: usize,
    sample_count: usize,
    start_idx: usize,
    end_idx: usize,
    out_min_ptr_num: usize,
    out_max_ptr_num: usize,
    bins: usize,
) void {
    if (samples_ptr_num == 0 or out_min_ptr_num == 0 or out_max_ptr_num == 0 or bins == 0) return;

    const samples: [*]const f32 = @ptrFromInt(samples_ptr_num);
    const out_min: [*]f32 = @ptrFromInt(out_min_ptr_num);
    const out_max: [*]f32 = @ptrFromInt(out_max_ptr_num);

    if (sample_count == 0) {
        for (0..bins) |idx| {
            out_min[idx] = 0;
            out_max[idx] = 0;
        }
        return;
    }

    const clamped_start = @min(start_idx, sample_count - 1);
    const raw_end = @min(end_idx, sample_count);
    const clamped_end = if (raw_end <= clamped_start) clamped_start + 1 else raw_end;
    const range_len = clamped_end - clamped_start;

    for (0..bins) |bin_index| {
        const segment_start = clamped_start + ((bin_index * range_len) / bins);
        var segment_end = clamped_start + (((bin_index + 1) * range_len) / bins);

        if (segment_end <= segment_start) {
            segment_end = @min(segment_start + 1, sample_count);
        }

        var min_value: f32 = 1.0;
        var max_value: f32 = -1.0;

        for (segment_start..segment_end) |sample_index| {
            const sample = samples[sample_index];
            if (std.math.isNan(sample)) continue;
            if (sample < min_value) min_value = sample;
            if (sample > max_value) max_value = sample;
        }

        if (max_value < min_value) {
            min_value = 0;
            max_value = 0;
        }

        out_min[bin_index] = min_value;
        out_max[bin_index] = max_value;
    }
}
